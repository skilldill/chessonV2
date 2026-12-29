export type FigureColor = 'white' | 'black';
export type FigureType = 'pawn' | 'bishop' | 'knight' | 'rook' | 'queen' | 'king';
export type MoveQuality = 'excellent' | 'good' | 'normal' | 'bad' | 'blunder';
export type Phase = 'opening' | 'middlegame' | 'endgame';
export type Terminal = 'checkmate' | 'stalemate' | 'insufficient' | 'repetition' | 'fiftyMoves';

export type AnalysisMoveData = {
  FEN: string;
  from: [number, number];
  to: [number, number];
  figure: {
    color: FigureColor;
    type: FigureType;
  };
};

export type EngineEvaluation = {
  scoreCp: number;
  mateIn?: number;
  bestMove?: string;
  depth?: number;
  nodes?: number;
  terminal?: Terminal;
};

export type EngineTopMove = {
  uci: string;
  scoreCp: number;
  mateIn?: number;
  depth?: number;
  multipv: number;
};

export type AnalysisBestMove = {
  uci: string;
  notation: string;
  from: [number, number];
  to: [number, number];
};

export type AnalysisGraphPoint = {
  ply: number;
  moveNumber: number;
  score: number;
  mateIn?: number;
  winPercent: number;
  nodes?: number;
  depth?: number;
  terminal?: Terminal;
  phase?: Phase;
  quality?: MoveQuality;
};

export type AnalysisCounter = Record<MoveQuality, number>;

export type AnalysisSideSummary = AnalysisCounter & {
  accuracy: number | null;
  averageLossCp: number | null;
  phases: Partial<Record<Phase, number>>;
  bestMoves: number;
  missedMates: number;
  accuracyLabel: string;
};

export type AnalyzedMove = {
  ply: number;
  moveNumber: number;
  color: FigureColor;
  from: [number, number];
  to: [number, number];
  notation: string;
  quality: MoveQuality;
  qualityDescription: string;
  beforeScore: number;
  afterScore: number;
  beforeMateIn?: number;
  afterMateIn?: number;
  winLoss: number;
  moveAccuracy: number;
  isBest: boolean;
  missedMate: boolean;
  phase: Phase;
  lossCp: number;
  fenBefore: string;
  fenAfter: string;
  bestMove?: AnalysisBestMove;
  nextBestMove?: AnalysisBestMove;
};

export type GameAnalysisResult = {
  initialFEN: string;
  graph: AnalysisGraphPoint[];
  counters: {
    white: AnalysisSideSummary;
    black: AnalysisSideSummary;
  };
  moves: AnalyzedMove[];
  summary: {
    text: string;
    keyMomentPly?: number;
    bestMovePly?: number;
    bestMoveText?: string;
  };
};
