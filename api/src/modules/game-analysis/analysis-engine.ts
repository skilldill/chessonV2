import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import type { EngineEvaluation, EngineTopMove } from './types';

type Deferred<T> = {
  resolve: (value: T) => void;
  reject: (error: Error) => void;
  timeout: ReturnType<typeof setTimeout>;
};

type PendingEvaluation = Deferred<EngineEvaluationWithTopMoves> & {
  result?: EngineEvaluation;
  multiPv: boolean;
  topMoves: Map<number, Partial<EngineTopMove>>;
};

type EngineEvaluationWithTopMoves = {
  evaluation?: EngineEvaluation;
  topMoves: Map<number, Partial<EngineTopMove>>;
};

type Task<T> = () => Promise<T>;

class AsyncMutex {
  private queue: Promise<void> = Promise.resolve();

  runExclusive<T>(task: Task<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );

    return run;
  }
}

const DEFAULT_STARTUP_TIMEOUT_MS = 10_000;
const DEFAULT_REQUEST_TIMEOUT_BUFFER_MS = 2_000;
const DEFAULT_MOVE_TIME_MS = 100;
const MATE_SCORE_CP = 10_000;

export class AnalysisEngine {
  private process: ChildProcessWithoutNullStreams | null = null;
  private readonly decoder = new TextDecoder();
  private readonly mutex = new AsyncMutex();
  private stdoutBuffer = '';
  private startupPromise: Promise<void> | null = null;
  private isStopping = false;

  private pendingUci: Deferred<void> | null = null;
  private pendingReady: Deferred<void> | null = null;
  private pendingEvaluation: PendingEvaluation | null = null;

  constructor(
    private readonly options: {
      stockfishPath: string;
      startupTimeoutMs?: number;
      requestTimeoutBufferMs?: number;
    },
  ) {}

  async start(): Promise<void> {
    if (this.isProcessUsable()) {
      return;
    }

    if (this.startupPromise) {
      return this.startupPromise;
    }

    this.isStopping = false;
    this.startupPromise = this.bootProcess();

    try {
      await this.startupPromise;
    } finally {
      this.startupPromise = null;
    }
  }

  async stop(): Promise<void> {
    this.isStopping = true;
    this.failAllPending(new Error('Analysis engine is stopping'));

    if (!this.process) {
      return;
    }

    const processRef = this.process;
    await new Promise<void>((resolve) => {
      const onExit = () => {
        processRef.off('exit', onExit);
        resolve();
      };

      processRef.once('exit', onExit);
      this.writeIfRunning('quit');

      setTimeout(() => {
        if (!processRef.killed) {
          processRef.kill('SIGKILL');
        }
      }, 1_000);
    });
  }

  async evaluateFen(input: {
    fen: string; initialFEN?: string; moves?: string[]; nodes?: number; moveTimeMs?: number; newGame?: boolean;
  }): Promise<EngineEvaluation> {
    return this.mutex.runExclusive(async () => {
      const fen = input.fen.trim();
      await this.ensureRunning();
      if (input.newGame) await this.sendCommand('ucinewgame');
      await this.sendIsReady();
      const history = input.moves?.length ? ' moves ' + input.moves.join(' ') : '';
      await this.sendCommand(`position fen ${input.initialFEN ?? fen}${history}`);
      const { evaluation } = await this.executeGo(input.moveTimeMs ?? DEFAULT_MOVE_TIME_MS, input.nodes);
      if (!evaluation) throw new Error('Stockfish returned no exact evaluation');
      const sideToMove = getSideToMove(fen);

      return {
        ...evaluation,
        scoreCp: sideToMove === 'b' ? -evaluation.scoreCp : evaluation.scoreCp,
        mateIn: evaluation.mateIn === undefined
          ? undefined
          : sideToMove === 'b'
            ? -evaluation.mateIn
            : evaluation.mateIn,
      };
    });
  }

  async evaluateFenTopMoves(input: { fen: string; moveTimeMs?: number; multiPv?: number }): Promise<EngineTopMove[]> {
    return this.mutex.runExclusive(async () => {
      const fen = input.fen.trim();
      const multiPv = Math.max(1, Math.min(input.multiPv ?? 3, 10));

      await this.ensureRunning();
      await this.sendIsReady();
      await this.sendCommand(`setoption name MultiPV value ${multiPv}`);
      await this.sendIsReady();
      await this.sendCommand(`position fen ${fen}`);

      try {
        const evaluation = await this.executeGo(input.moveTimeMs ?? DEFAULT_MOVE_TIME_MS, undefined, true);
        const sideToMove = getSideToMove(fen);

        return [...evaluation.topMoves.values()]
          .filter((move): move is EngineTopMove => Boolean(move.uci && move.scoreCp !== undefined && move.multipv))
          .map((move) => ({
            ...move,
            scoreCp: sideToMove === 'b' ? -move.scoreCp : move.scoreCp,
            mateIn: move.mateIn === undefined
              ? undefined
              : sideToMove === 'b'
                ? -move.mateIn
                : move.mateIn,
          }))
          .sort((a, b) => a.multipv - b.multipv);
      } finally {
        if (multiPv !== 1) {
          await this.sendCommand('setoption name MultiPV value 1');
          await this.sendIsReady();
        }
      }
    });
  }

  private async bootProcess(): Promise<void> {
    const child = spawn(this.options.stockfishPath, [], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    this.process = child;
    this.stdoutBuffer = '';

    child.stdout.on('data', (chunk: Buffer) => {
      this.handleStdoutChunk(chunk);
    });

    child.stderr.on('data', (chunk: Buffer) => {
      const message = chunk.toString('utf8').trim();
      if (message) {
        console.error('[game-analysis] stockfish stderr:', message);
      }
    });

    child.on('error', (error) => {
      this.handleProcessFailure(error);
    });

    child.on('exit', (code, signal) => {
      this.handleExit(code, signal);
    });

    await this.sendUciHandshake();
    await this.sendCommand('setoption name Threads value 1');
    await this.sendCommand('setoption name Hash value 32');
    await this.sendIsReady();
  }

  private async ensureRunning(): Promise<void> {
    if (this.isProcessUsable()) {
      return;
    }

    this.process = null;
    await this.start();
  }

  private executeGo(moveTimeMs: number, nodes?: number, multiPv = false): Promise<EngineEvaluationWithTopMoves> {
    if (this.pendingEvaluation) {
      return Promise.reject(new Error('Analysis engine is already evaluating a position'));
    }

    const timeout = this.createTimeout(moveTimeMs + (this.options.requestTimeoutBufferMs ?? DEFAULT_REQUEST_TIMEOUT_BUFFER_MS), () => {
      if (!this.pendingEvaluation) {
        return;
      }

      const request = this.pendingEvaluation;
      this.pendingEvaluation = null;
      this.writeIfRunning('stop');
      request.reject(new Error('Analysis evaluation timed out'));
    });

    const promise = new Promise<EngineEvaluationWithTopMoves>((resolve, reject) => {
      this.pendingEvaluation = {
        resolve,
        reject,
        timeout,
        multiPv,
        topMoves: new Map(),
      };
    });

    this.safeWrite(`go ${nodes ? 'nodes ' + nodes + ' ' : ''}movetime ${moveTimeMs}`);

    return promise;
  }

  private async sendUciHandshake(): Promise<void> {
    const timeout = this.createTimeout(this.options.startupTimeoutMs ?? DEFAULT_STARTUP_TIMEOUT_MS, () => {
      this.pendingUci?.reject(new Error('Analysis Stockfish UCI handshake timed out'));
      this.pendingUci = null;
    });

    const promise = new Promise<void>((resolve, reject) => {
      this.pendingUci = { resolve, reject, timeout };
    });

    await this.sendCommand('uci');
    await promise;
  }

  private async sendIsReady(): Promise<void> {
    const timeout = this.createTimeout(this.options.startupTimeoutMs ?? DEFAULT_STARTUP_TIMEOUT_MS, () => {
      this.pendingReady?.reject(new Error('Analysis Stockfish did not send readyok in time'));
      this.pendingReady = null;
    });

    const promise = new Promise<void>((resolve, reject) => {
      this.pendingReady = { resolve, reject, timeout };
    });

    await this.sendCommand('isready');
    await promise;
  }

  private handleStdoutChunk(chunk: Buffer): void {
    this.stdoutBuffer += this.decoder.decode(chunk, { stream: true });

    let lineEnd = this.stdoutBuffer.indexOf('\n');
    while (lineEnd >= 0) {
      const line = this.stdoutBuffer.slice(0, lineEnd).replace(/\r$/, '').trim();
      this.stdoutBuffer = this.stdoutBuffer.slice(lineEnd + 1);

      if (line) {
        this.handleEngineLine(line);
      }

      lineEnd = this.stdoutBuffer.indexOf('\n');
    }
  }

  private handleEngineLine(line: string): void {
    if (line === 'uciok' && this.pendingUci) {
      const request = this.pendingUci;
      this.pendingUci = null;
      clearTimeout(request.timeout);
      request.resolve();
      return;
    }

    if (line === 'readyok' && this.pendingReady) {
      const request = this.pendingReady;
      this.pendingReady = null;
      clearTimeout(request.timeout);
      request.resolve();
      return;
    }

    if (line.startsWith('info ')) {
      this.parseInfoLine(line);
      return;
    }

    if (line.startsWith('bestmove')) {
      this.parseBestMoveLine(line);
    }
  }

  private parseInfoLine(line: string): void {
    if (!this.pendingEvaluation) {
      return;
    }

    const depthMatch = line.match(/\bdepth\s+(\d+)/);
    const multiPvMatch = line.match(/\bmultipv\s+(\d+)/);
    const pvMoveMatch = line.match(/\bpv\s+(\S+)/);
    const multiPv = multiPvMatch ? Number.parseInt(multiPvMatch[1], 10) : 1;

    const score = line.match(/\bscore\s+(cp|mate)\s+(-?\d+)/);
    if (!score) return;
    const value = Number(score[2]);
    const mateIn = score[1] === 'mate' ? value : undefined;
    const scoreCp = mateIn === undefined ? value : mateIn > 0 ? MATE_SCORE_CP : -MATE_SCORE_CP;
    const depth = depthMatch ? Number(depthMatch[1]) : undefined;
    const nodes = line.match(/\bnodes\s+(\d+)/);
    const uci = pvMoveMatch?.[1];

    // Keep puzzle generation's MultiPV ranking independent of the single-PV review.
    if (this.pendingEvaluation.multiPv && uci) {
      this.pendingEvaluation.topMoves.set(multiPv, { uci, depth, scoreCp, mateIn, multipv: multiPv });
    }

    // Use a single completed search iteration. A later bound, currmove or
    // depth-only line must never replace any part of the last exact PV.
    if (multiPv !== 1 || /\b(lowerbound|upperbound)\b/.test(line)) return;
    if (!uci && depth !== 0) return;
    this.pendingEvaluation.result = {
      scoreCp, mateIn, bestMove: uci, depth, nodes: nodes ? Number(nodes[1]) : undefined,
    };
  }

  private parseBestMoveLine(line: string): void {
    const request = this.pendingEvaluation;
    if (!request) return;
    this.pendingEvaluation = null;
    clearTimeout(request.timeout);

    const terminal = /^bestmove\s+(\(none\)|0000)/.test(line);
    if (!request.multiPv && !terminal && !request.result?.bestMove) {
      request.reject(new Error('Stockfish returned no exact principal variation'));
      return;
    }
    request.resolve({ evaluation: request.result, topMoves: request.topMoves });
  }

  private handleProcessFailure(error: Error): void {
    this.failAllPending(error);

    if (!this.isStopping) {
      console.error('[game-analysis] stockfish process error:', error.message);
    }
  }

  private handleExit(code: number | null, signal: NodeJS.Signals | null): void {
    this.process = null;
    this.stdoutBuffer = '';
    this.failAllPending(new Error(`Analysis Stockfish exited (code=${code ?? 'null'}, signal=${signal ?? 'null'})`));

    if (!this.isStopping) {
      console.error('[game-analysis] stockfish exited unexpectedly');
    }
  }

  private failAllPending(error: Error): void {
    this.rejectAndClear(this.pendingUci, error);
    this.pendingUci = null;

    this.rejectAndClear(this.pendingReady, error);
    this.pendingReady = null;

    this.rejectAndClear(this.pendingEvaluation, error);
    this.pendingEvaluation = null;
  }

  private rejectAndClear<T>(request: Deferred<T> | null, error: Error): void {
    if (!request) {
      return;
    }

    clearTimeout(request.timeout);
    request.reject(error);
  }

  private async sendCommand(command: string): Promise<void> {
    this.safeWrite(command);
  }

  private safeWrite(command: string): void {
    if (!this.isProcessUsable()) {
      this.process = null;
      throw new Error('Analysis Stockfish process is not running');
    }

    this.process!.stdin.write(`${command}\n`);
  }

  private writeIfRunning(command: string): void {
    if (!this.isProcessUsable()) {
      this.process = null;
      return;
    }

    this.process!.stdin.write(`${command}\n`);
  }

  private isProcessUsable(): boolean {
    return Boolean(
      this.process
        && !this.process.stdin.destroyed
        && !this.process.killed
        && this.process.exitCode === null,
    );
  }

  private createTimeout(durationMs: number, onTimeout: () => void): ReturnType<typeof setTimeout> {
    return setTimeout(onTimeout, durationMs);
  }
}

function getSideToMove(fen: string): 'w' | 'b' {
  const sideToMove = fen.split(/\s+/)[1];
  return sideToMove === 'b' ? 'b' : 'w';
}
