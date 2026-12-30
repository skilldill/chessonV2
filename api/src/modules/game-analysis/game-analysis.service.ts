import { Game } from '../../../models/Game';
import { GameAnalysis } from '../../../models/GameAnalysis';
import { AnalysisEngine } from './analysis-engine';
import { reviewGame, type ReviewStage } from './review';
import type { AnalysisMoveData, GameAnalysisResult } from './types';

type Subscriber = {
  send: (event: string, data: unknown) => void;
  close: () => void;
};

const STALE_RUNNING_MS = 10 * 60 * 1000;
const ANALYSIS_VERSION = 10;

export class GameAnalysisService {
  private readonly runningGameIds = new Set<string>();
  private readonly subscribers = new Map<string, Set<Subscriber>>();
  private readonly queue: Promise<void> = Promise.resolve();
  private queueTail: Promise<void> = this.queue;

  constructor(private readonly engine: AnalysisEngine) {}

  async start(): Promise<void> {
    await this.engine.start();
  }

  async stop(): Promise<void> {
    for (const subscribers of this.subscribers.values()) {
      for (const subscriber of subscribers) {
        subscriber.close();
      }
    }

    this.subscribers.clear();
    await this.engine.stop();
  }

  async getOrStart(gameId: string) {
    const existing = await GameAnalysis.findOne({ gameId }).lean();

    if (existing?.status === 'done' && existing.analysisVersion === ANALYSIS_VERSION) {
      return existing;
    }

    if (existing?.status === 'running' && existing.analysisVersion === ANALYSIS_VERSION &&
        (this.runningGameIds.has(gameId) || !this.isStale(existing.startedAt))) {
      if (!this.runningGameIds.has(gameId)) {
        this.enqueue(gameId);
      }

      return existing;
    }

    const analysis = await GameAnalysis.findOneAndUpdate(
      { gameId },
      {
        $set: {
          status: 'running',
          progressStage: 'preview',
          analysisVersion: ANALYSIS_VERSION,
          progressCurrent: 0,
          progressTotal: 0,
          startedAt: new Date(),
        },
        $unset: { finishedAt: '', error: '', result: '' },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    ).lean();

    this.enqueue(gameId);
    return analysis;
  }

  async retry(gameId: string) {
    if (this.runningGameIds.has(gameId)) return GameAnalysis.findOne({ gameId }).lean();
    await GameAnalysis.findOneAndUpdate(
      { gameId },
      {
        $set: {
          status: 'running',
          progressStage: 'preview',
          analysisVersion: ANALYSIS_VERSION,
          progressCurrent: 0,
          progressTotal: 0,
          startedAt: new Date(),
        },
        $unset: { finishedAt: '', error: '', result: '' },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );

    this.enqueue(gameId);
    return this.getOrStart(gameId);
  }

  subscribe(gameId: string, subscriber: Subscriber): () => void {
    const subscribers = this.subscribers.get(gameId) ?? new Set<Subscriber>();
    subscribers.add(subscriber);
    this.subscribers.set(gameId, subscribers);

    const unsubscribe = () => {
      subscribers.delete(subscriber);
      if (subscribers.size === 0 && this.subscribers.get(gameId) === subscribers) {
        this.subscribers.delete(gameId);
      }
    };

    void this.sendSnapshot(gameId, subscriber).catch(error => {
      console.error('[game-analysis] snapshot failed:', error);
      unsubscribe();
      subscriber.close();
    });
    return unsubscribe;
  }

  private enqueue(gameId: string): void {
    if (this.runningGameIds.has(gameId)) {
      return;
    }

    this.runningGameIds.add(gameId);
    this.queueTail = this.queueTail
      .then(() => this.runAnalysis(gameId))
      .catch((error) => {
        console.error('[game-analysis] queue task failed:', error);
      })
      .finally(() => {
        this.runningGameIds.delete(gameId);
      });
  }

  private async runAnalysis(gameId: string): Promise<void> {
    try {
      const game = await Game.findOne({ roomId: gameId }).lean();
      if (!game) {
        throw new Error('Game not found');
      }
      if (game.excludedFromAnalysis || game.gameMode === 'twoQueens') {
        throw new Error('Analysis is disabled for this game mode');
      }

      const moveHistory = Array.isArray(game.moveHistory) ? game.moveHistory as AnalysisMoveData[] : [];
      if (moveHistory.length === 0) {
        throw new Error('Game has no moves to analyze');
      }

      const result = await reviewGame(this.engine, { initialFEN: game.initialFEN, moveHistory },
        (current, total, stage, preview) => this.updateProgress(gameId, current, total, stage, preview));

      const saved = await GameAnalysis.findOneAndUpdate(
        { gameId },
        {
          $set: {
            status: 'done',
            analysisVersion: ANALYSIS_VERSION,
            progressCurrent: moveHistory.length,
            progressTotal: moveHistory.length,
            finishedAt: new Date(),
            result,
          },
          $unset: { error: '', progressStage: '' },
        },
        { new: true },
      ).lean();

      this.publish(gameId, 'done', { analysis: saved });
      this.closeSubscribers(gameId);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const saved = await GameAnalysis.findOneAndUpdate(
        { gameId },
        {
          $set: {
            status: 'failed',
            error: message,
            finishedAt: new Date(),
          },
        },
        { new: true },
      ).lean();

      this.publish(gameId, 'failed', { error: message, analysis: saved });
      this.closeSubscribers(gameId);
    }
  }

  private async updateProgress(
    gameId: string, current: number, total: number, stage: ReviewStage, preview?: GameAnalysisResult,
  ): Promise<void> {
    const progress = { progressStage: stage, progressCurrent: current, progressTotal: total };
    if (preview) {
      // Keep the report available to late subscribers without marking it as final.
      const analysis = await GameAnalysis.findOneAndUpdate(
        { gameId },
        { $set: { ...progress, result: preview } },
        { new: true },
      ).lean();
      this.publish(gameId, 'snapshot', { analysis });
      return;
    }

    await GameAnalysis.updateOne({ gameId }, { $set: progress });

    this.publish(gameId, 'progress', {
      stage,
      current,
      total,
    });
  }

  private async sendSnapshot(gameId: string, subscriber: Subscriber): Promise<void> {
    const analysis = await GameAnalysis.findOne({ gameId }).lean();
    const subscribers = this.subscribers.get(gameId);
    if (!subscribers?.has(subscriber)) return;
    if (analysis) subscriber.send('snapshot', { analysis });
    if (analysis?.status === 'running') return;
    subscribers.delete(subscriber);
    if (!subscribers.size) this.subscribers.delete(gameId);
    subscriber.close();
  }

  private publish(gameId: string, event: string, data: unknown): void {
    const subscribers = this.subscribers.get(gameId);
    if (!subscribers) {
      return;
    }

    for (const subscriber of subscribers) {
      try {
        subscriber.send(event, data);
      } catch {
        subscribers.delete(subscriber);
        subscriber.close();
      }
    }
  }

  private closeSubscribers(gameId: string): void {
    const subscribers = this.subscribers.get(gameId);
    if (!subscribers) {
      return;
    }

    for (const subscriber of subscribers) {
      subscriber.close();
    }

    this.subscribers.delete(gameId);
  }

  private isStale(startedAt?: Date): boolean {
    if (!startedAt) {
      return true;
    }

    return Date.now() - new Date(startedAt).getTime() > STALE_RUNNING_MS;
  }
}

export const gameAnalysisService = new GameAnalysisService(
  new AnalysisEngine({
    stockfishPath: process.env.STOCKFISH_PATH || 'stockfish',
  }),
);
