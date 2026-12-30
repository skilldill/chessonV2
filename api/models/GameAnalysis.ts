import type { GameAnalysisResult } from '../src/modules/game-analysis/types';
import mongoose, { Schema, Document } from 'mongoose';

export type AnalysisStatus = 'running' | 'done' | 'failed';
export type MoveQuality = 'excellent' | 'good' | 'normal' | 'bad' | 'blunder';

export interface IGameAnalysis extends Document {
  gameId: string;
  analysisVersion?: number;
  uniqueViewerKeys?: string[];
  status: AnalysisStatus;
  progressCurrent: number;
  progressTotal: number;
  startedAt: Date;
  finishedAt?: Date;
  error?: string;
  progressStage?: 'preview' | 'quick' | 'deep';
  result?: GameAnalysisResult;
  createdAt: Date;
  updatedAt: Date;
}

const CounterSchema = new Schema(
  {
    excellent: { type: Number, required: true, default: 0 },
    good: { type: Number, required: true, default: 0 },
    normal: { type: Number, default: 0 },
    bestMoves: Number,
    missedMates: Number,
    phases: { opening: Number, middlegame: Number, endgame: Number },
    bad: { type: Number, required: true, default: 0 },
    blunder: { type: Number, required: true, default: 0 },
    accuracy: Number,
    averageLossCp: Number,
    accuracyLabel: { type: String, required: false, default: 'Отличная игра' },
  },
  { _id: false },
);

// A terminal position has no recommendation. Inline array paths would
// otherwise create { from: [], to: [] } even when the move is absent.
const BestMoveSchema = new Schema(
  { uci: String, notation: String, from: [Number], to: [Number] },
  { _id: false },
);

const GameAnalysisSchema = new Schema<IGameAnalysis>(
  {
    gameId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    analysisVersion: {
      type: Number,
      required: false,
      default: 1,
    },
    uniqueViewerKeys: {
      type: [String],
      required: false,
      default: [],
      select: false,
    },
    status: {
      type: String,
      enum: ['running', 'done', 'failed'],
      required: true,
      index: true,
    },
    progressStage: String,
    progressCurrent: {
      type: Number,
      required: true,
      default: 0,
    },
    progressTotal: {
      type: Number,
      required: true,
      default: 0,
    },
    startedAt: {
      type: Date,
      required: true,
      default: () => new Date(),
    },
    finishedAt: Date,
    error: String,
    result: {
      initialFEN: String,
      graph: [
        {
          _id: false,
          ply: Number,
          moveNumber: Number,
          score: Number,
          winPercent: Number,
          mateIn: Number,
          depth: Number,
          nodes: Number,
          terminal: String,
          phase: String,
          quality: {
            type: String,
            enum: ['excellent', 'good', 'normal', 'bad', 'blunder'],
            required: false,
          },
        },
      ],
      counters: {
        white: CounterSchema,
        black: CounterSchema,
      },
      moves: [
        {
          _id: false,
          ply: Number,
          moveNumber: Number,
          color: {
            type: String,
            enum: ['white', 'black'],
          },
          from: [Number],
          to: [Number],
          notation: String,
          quality: {
            type: String,
            enum: ['excellent', 'good', 'normal', 'bad', 'blunder'],
          },
          qualityDescription: String,
          beforeScore: Number,
          afterScore: Number,
          lossCp: Number,
          beforeMateIn: Number,
          afterMateIn: Number,
          winLoss: Number,
          moveAccuracy: Number,
          isBest: Boolean,
          missedMate: Boolean,
          phase: String,
          fenBefore: String,
          fenAfter: String,
          bestMove: BestMoveSchema,
          nextBestMove: BestMoveSchema,
        },
      ],
      summary: {
        text: String,
        keyMomentPly: Number,
        bestMovePly: Number,
        bestMoveText: String,
      },
    },
  },
  {
    timestamps: true,
  },
);

GameAnalysisSchema.index({ createdAt: 1, status: 1 });

export const GameAnalysis = mongoose.model<IGameAnalysis>('GameAnalysis', GameAnalysisSchema);
