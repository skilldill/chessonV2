import type { AnalysisSideSummary, AnalyzedMove, EngineEvaluation, FigureColor, MoveQuality, Phase } from './types';

// Lichess Win%, Accuracy% and advice thresholds:
// https://lichess.org/page/accuracy and lila/modules/{analyse,tree}.
// Scores always face White. Winning chances used for advice are uncapped.
const clampCp = (cp: number) => Math.min(1000, Math.max(-1000, cp));
const chances = (cp: number) => 100 / (1 + Math.exp(-0.00368208 * cp));
export const winPercent = (scoreCp: number) => chances(clampCp(scoreCp));
export const displayScore = (e: EngineEvaluation) => e.mateIn === undefined ? e.scoreCp / 100 : Math.sign(e.scoreCp) * 10;

export function moveAccuracy(loss: number): number {
  if (loss <= 0) return 100;
  const raw = 103.1668100711649 * Math.exp(-0.04354415386753951 * loss) - 3.166924740191411;
  return Math.min(100, Math.max(0, raw + 1));
}

function classify(loss: number): MoveQuality {
  if (loss >= 15) return 'blunder';
  if (loss >= 10) return 'bad';
  if (loss >= 5) return 'normal';
  return 'good';
}

function mateQuality(remainingAdvantage: number): MoveQuality {
  if (remainingAdvantage > 999) return 'normal';
  if (remainingAdvantage > 700) return 'bad';
  return 'blunder';
}

export function assessMove(before: EngineEvaluation, after: EngineEvaluation, color: FigureColor, uci: string) {
  const sign = color === 'white' ? 1 : -1;
  const from = sign * before.scoreCp;
  const to = sign * after.scoreCp;
  const isBest = before.bestMove === uci;
  const hadMate = before.mateIn !== undefined;
  const hasMate = after.mateIn !== undefined;
  const missedMate = !isBest && hadMate && from > 0 && (!hasMate || to < 0);
  const allowedMate = !isBest && !hadMate && hasMate && to < 0;

  // Deeper search at the next ply may discover a new tactic even on the PV.
  // Never charge the player for playing the engine's first choice.
  const lossCp = isBest ? 0 : Math.max(0, clampCp(from) - clampCp(to));
  const winLoss = isBest ? 0 : Math.max(0, winPercent(from) - winPercent(to));
  let quality: MoveQuality;
  if (isBest) quality = 'excellent';
  else if (missedMate) quality = mateQuality(hasMate ? 0 : to);
  else if (allowedMate) quality = mateQuality(-from);
  else if (hadMate || hasMate) quality = 'good';
  else quality = classify(chances(from) - chances(to));

  return { quality, lossCp, winLoss, isBest, missedMate, moveAccuracy: moveAccuracy(winLoss) };
}

export function describeMove(move: ReturnType<typeof assessMove>) {
  if (move.isBest) return 'Лучший ход в позиции';
  if (move.missedMate) return 'Упущен форсированный мат';
  return move.winLoss > 0 ? `Снижение шансов на победу на ${move.winLoss.toFixed(1)} п. п.` : 'Без потери шансов на победу';
}

function accuracyLabel(accuracy: number | null): string {
  if (accuracy === null) return '—';
  if (accuracy >= 95) return 'Отличная игра';
  if (accuracy >= 85) return 'Хорошая игра';
  if (accuracy >= 70) return 'Средняя игра';
  if (accuracy >= 50) return 'Много ошибок';
  return 'Очень много ошибок';
}

function volatility(values: number[]) {
  const mean = values.reduce((total, x) => total + x, 0) / values.length;
  const variance = values.reduce((total, x) => total + (x - mean) ** 2, 0) / values.length;
  return Math.min(12, Math.max(0.5, Math.sqrt(variance)));
}

// Windows span both players' moves. Select one player's samples only after
// calculating weights. This also handles a game starting with Black to move.
export function gameAccuracy(moves: AnalyzedMove[], percentages: number[], color: FigureColor) {
  const size = Math.min(8, Math.max(2, Math.floor(moves.length / 10)));
  let sum = 0, weights = 0, reciprocal = 0, count = 0;
  moves.forEach((move, index) => {
    if (move.color !== color) return;
    const start = Math.max(0, index + 2 - size);
    const weight = volatility(percentages.slice(start, start + size));
    sum += weight * move.moveAccuracy;
    weights += weight;
    reciprocal += 1 / move.moveAccuracy;
    count++;
  });
  if (!count) return null;
  const harmonic = count / reciprocal; // a zero accuracy produces 1/Infinity = 0
  return Math.round((sum / weights + harmonic) / 2);
}

export function sideSummary(moves: AnalyzedMove[], percentages: number[], color: FigureColor): AnalysisSideSummary {
  const own = moves.filter(move => move.color === color);
  const accuracy = gameAccuracy(moves, percentages, color);
  const summary: AnalysisSideSummary = {
    excellent: 0, good: 0, normal: 0, bad: 0, blunder: 0, bestMoves: 0, missedMates: 0,
    accuracy, accuracyLabel: accuracyLabel(accuracy),
    averageLossCp: own.length ? Math.round(own.reduce((sum, m) => sum + m.lossCp, 0) / own.length) : null,
    phases: {},
  };
  for (const move of own) {
    summary[move.quality]++;
    if (move.isBest) summary.bestMoves++;
    if (move.missedMate) summary.missedMates++;
  }

  for (const phase of ['opening', 'middlegame', 'endgame'] as Phase[]) {
    const start = moves.findIndex(m => m.phase === phase);
    if (start < 0) continue;
    const section = moves.filter(m => m.phase === phase);
    const value = gameAccuracy(section, percentages.slice(start, start + section.length + 1), color);
    if (value !== null) summary.phases[phase] = value;
  }
  return summary;
}
