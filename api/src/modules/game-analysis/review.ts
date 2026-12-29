import type { AnalysisEngine } from './analysis-engine';
import { assessMove, describeMove, displayScore, sideSummary, winPercent } from './analysis-classifier';
import { bestMove, replayGame, type ReplayedMove } from './notation';
import type { AnalysisMoveData, AnalyzedMove, EngineEvaluation, GameAnalysisResult, Terminal } from './types';

function budget(name: string, fallback: number) {
  const value = Number(process.env[name]);
  return Number.isSafeInteger(value) && value > 0 ? value : fallback;
}

const quickNodes = budget('ANALYSIS_NODES', 100_000);
const quickMs = budget('ANALYSIS_MOVE_TIME_MS', 1500);
export const reviewLimits = {
  quick: { nodes: quickNodes, moveTimeMs: quickMs },
  deep: {
    nodes: Math.max(quickNodes, budget('ANALYSIS_DEEP_NODES', 500_000)),
    moveTimeMs: Math.max(quickMs, budget('ANALYSIS_DEEP_TIME_MS', 6000)),
  },
};

function terminalScore(terminal: Terminal, last: ReplayedMove): EngineEvaluation {
  return terminal === 'checkmate'
    ? { terminal, scoreCp: last.color === 'white' ? 10000 : -10000, mateIn: 0 }
    : { terminal, scoreCp: 0 };
}

function needsReview(move: ReplayedMove, before: EngineEvaluation, after: EngineEvaluation) {
  const { quality, isBest } = assessMove(before, after, move.color, move.uci);
  if (quality === 'blunder' || quality === 'bad' || quality === 'normal') return true;
  if ((before.mateIn === undefined) !== (after.mateIn === undefined)) return true;
  if (before.mateIn !== undefined || after.mateIn !== undefined) {
    return !isBest || Math.sign(before.scoreCp) !== Math.sign(after.scoreCp);
  }
  const swing = Math.abs(winPercent(before.scoreCp) - winPercent(after.scoreCp));
  return swing >= 4 || (isBest && Math.abs(before.scoreCp - after.scoreCp) > 15);
}

export async function reviewGame(
  engine: Pick<AnalysisEngine, 'evaluateFen'>,
  input: { initialFEN: string; moveHistory: AnalysisMoveData[] },
  progress: (current: number, total: number, stage: 'quick' | 'deep') => Promise<void>,
): Promise<GameAnalysisResult> {
  const { initialFEN, moves, terminal } = replayGame(input.initialFEN, input.moveHistory);
  if (!moves.length) throw new Error('Game has no moves to analyze');
  const positions = [initialFEN, ...moves.map(m => m.fenAfter)];
  const history = moves.map(m => m.uci);
  const scores: EngineEvaluation[] = [];

  async function search(i: number, stage: 'quick' | 'deep') {
    if (i === moves.length && terminal) return terminalScore(terminal, moves[i - 1]);
    return engine.evaluateFen({
      initialFEN, fen: positions[i], moves: history.slice(0, i), newGame: i === 0 && stage === 'quick',
      ...reviewLimits[stage],
    });
  }

  await progress(0, positions.length, 'quick');
  for (let i = 0; i < positions.length; i++) {
    scores.push(await search(i, 'quick'));
    await progress(i + 1, positions.length, 'quick');
  }

  // Neighbours share the same position. Recheck both sides of each swing once,
  // including new swings uncovered by a deeper search. A FEN alone is not a cache key.
  const refine = new Set<number>();
  const check = (i: number) => {
    if (!moves[i] || !needsReview(moves[i], scores[i], scores[i + 1])) return;
    refine.add(i);
    if (!scores[i + 1].terminal) refine.add(i + 1);
  };
  moves.forEach((_, i) => check(i));
  let done = 0;
  if (refine.size) await progress(0, refine.size, 'deep');
  for (const i of refine) {
    scores[i] = await search(i, 'deep');
    check(i - 1);
    check(i);
    await progress(++done, refine.size, 'deep');
  }

  const recommendations = scores.map((s, i) => bestMove(s.bestMove, positions[i]));
  const graph = scores.map((s, ply) => ({
    ply, moveNumber: moves[ply - 1]?.moveNumber ?? 0, score: displayScore(s),
    winPercent: winPercent(s.scoreCp), mateIn: s.mateIn, terminal: s.terminal,
    nodes: s.nodes, depth: s.depth, phase: moves[Math.max(0, ply - 1)].phase,
  }));
  const analyzed = moves.map((move, i): AnalyzedMove => {
    const { uci, ...metadata } = move;
    const assessment = assessMove(scores[i], scores[i + 1], move.color, uci);
    return {
      ...metadata, ...assessment, ply: i + 1, qualityDescription: describeMove(assessment),
      beforeScore: graph[i].score, afterScore: graph[i + 1].score,
      beforeMateIn: scores[i].mateIn, afterMateIn: scores[i + 1].mateIn,
      bestMove: recommendations[i], nextBestMove: recommendations[i + 1],
    };
  });
  const percentages = graph.map(point => point.winPercent);
  return {
    initialFEN,
    graph: graph.map((point, i) => ({ ...point, quality: analyzed[i - 1]?.quality })),
    moves: analyzed,
    counters: { white: sideSummary(analyzed, percentages, 'white'), black: sideSummary(analyzed, percentages, 'black') },
    summary: buildSummary(analyzed),
  };
}

function buildSummary(moves: AnalyzedMove[]): GameAnalysisResult['summary'] {
  const key = moves.filter(m => m.quality === 'blunder' || m.quality === 'bad')
    .sort((a, b) => b.winLoss - a.winLoss)[0];
  const best = moves.find(m => m.isBest && m.afterMateIn === 0) ?? moves.find(m => m.isBest);
  const notation = (m: AnalyzedMove) => `${m.moveNumber}${m.color === 'white' ? '.' : '...'} ${m.notation}`;
  return {
    text: key ? `${key.quality === 'blunder' ? 'Главный зевок' : 'Ключевая ошибка'} — ${notation(key)}`
      : 'Явных зевков и серьёзных ошибок не найдено.',
    keyMomentPly: key?.ply, bestMovePly: best?.ply, bestMoveText: best && notation(best),
  };
}
