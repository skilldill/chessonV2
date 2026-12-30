import { describe, expect, test } from 'bun:test';
import { Chess } from 'chess.js';
import { INITIAL_FEN } from '../constants/chess';
import { assessMove, gameAccuracy, moveAccuracy, winPercent } from '../src/modules/game-analysis/analysis-classifier';
import { AnalysisEngine } from '../src/modules/game-analysis/analysis-engine';
import { bestMove, replayGame, resolveRoomFen } from '../src/modules/game-analysis/notation';
import { reviewGame, reviewLimits } from '../src/modules/game-analysis/review';
import type { AnalysisMoveData, AnalyzedMove, EngineEvaluation } from '../src/modules/game-analysis/types';

function game(san: string, initialFEN = INITIAL_FEN) {
  const chess = new Chess(initialFEN);
  const coords = (square: string): [number, number] => [square.charCodeAt(0) - 97, 8 - Number(square[1])];
  const moveHistory = san.split(' ').map((s): AnalysisMoveData => {
    const m = chess.move(s);
    const names = { p: 'pawn', r: 'rook', n: 'knight', b: 'bishop', q: 'queen', k: 'king' } as const;
    return {
      from: coords(m.from), to: coords(m.to), FEN: chess.fen(),
      figure: { type: names[m.promotion ?? m.piece], color: m.color === 'w' ? 'white' : 'black' },
    };
  });
  return { initialFEN, moveHistory };
}

describe('position reconstruction', () => {
  test('preserves white castling rights and move clocks despite stale client FENs', () => {
    const { initialFEN, moveHistory } = game('e4 e5 Nf3 Nc6 Bc4 Nf6 d3 Be7 Nc3 O-O O-O');
    let position = initialFEN;
    for (const move of moveHistory) {
      const expected = move.FEN;
      move.FEN = INITIAL_FEN;
      position = resolveRoomFen(position, move);
      expect(position).toBe(expected);
    }
    const replay = replayGame(initialFEN, moveHistory);
    expect(replay.moves[9].fenAfter).toEndWith(' w KQ - 3 6');
    expect(replay.moves[10]).toMatchObject({ notation: 'O-O', moveNumber: 6, color: 'white' });
    expect(moveHistory[9].FEN).toBe(INITIAL_FEN);
  });

  test('legacy long castling and unique SAN when two knights can interpose', () => {
    const g = game('e4 e5 Nf3 d6 d4 Bg4 dxe5 Bxf3 Qxf3 dxe5 Bc4 Nf6 Qb3 Qe7 Nc3 c6 Bg5 b5 Nxb5 cxb5 Bxb5+ Nbd7 O-O-O');
    g.moveHistory[22].to = [1, 7];
    const moves = replayGame(g.initialFEN, g.moveHistory).moves;
    expect(moves.slice(-3).map(m => m.notation)).toEqual(['Bxb5+', 'Nbd7', 'O-O-O']);
    expect(moves[22]).toMatchObject({ uci: 'e1c1', to: [2, 7] });
    expect(bestMove('b8d7', moves[21].fenBefore)?.notation).toBe('Nbd7');
  });

  test('en passant, underpromotion, custom start with Black and fullmove 37', () => {
    const ep = game('e4 d5 e5 f5 exf6');
    ep.moveHistory[3].FEN = INITIAL_FEN;
    const pawn = replayGame(ep.initialFEN, ep.moveHistory).moves.at(-1)!;
    expect(pawn.fenBefore).toContain(' f6 ');
    expect(pawn.notation).toBe('exf6');
    const custom = game('e1=N+ Kh3', 'k7/8/8/8/8/8/4p1K1/8 b - - 0 37');
    custom.moveHistory[0].figure.type = 'pawn';
    const { moves } = replayGame(custom.initialFEN, custom.moveHistory);
    expect(moves[0]).toMatchObject({ uci: 'e2e1n', notation: 'e1=N+', moveNumber: 37, color: 'black' });
    expect(moves[1].moveNumber).toBe(38);
    expect(bestMove('e7e8q', '7k/4P3/8/8/8/8/8/K7 w - - 0 45')?.notation).toBe('e8=Q+');
  });

  test('repetition counts the initial position, legal draws and mate are distinguished', () => {
    for (const [san, fen, terminal] of [
      ['Nf3 Nf6 Ng1 Ng8 Nf3 Nf6 Ng1 Ng8', INITIAL_FEN, 'repetition'],
      ['f3 e5 g4 Qh4#', INITIAL_FEN, 'checkmate'],
      ['Qg6', '7k/5K2/8/6Q1/8/8/8/8 w - - 0 1', 'stalemate'],
      ['Kxe2', 'k7/8/8/8/8/8/4b3/4K3 w - - 0 1', 'insufficient'],
      ['Ra2', '7k/8/8/8/8/8/8/R3K3 w - - 99 50', 'fiftyMoves'],
    ] as const) {
      const input = game(san, fen);
      expect(replayGame(input.initialFEN, input.moveHistory).terminal).toBe(terminal);
    }
  });

  test('recovers historical coordinates only from a legal layout, rejects broken history', () => {
    const g = game('e4');
    g.moveHistory[0].to = [4, 1];
    expect(() => resolveRoomFen(INITIAL_FEN, g.moveHistory[0])).toThrow();
    expect(replayGame(INITIAL_FEN, g.moveHistory).moves[0].notation).toBe('e4');
    g.moveHistory[0].FEN = INITIAL_FEN;
    expect(() => replayGame(INITIAL_FEN, g.moveHistory)).toThrow('ply 1');
  });
});

describe('move quality and accuracy', () => {
  const quality = (a: number, b: number) => assessMove({ scoreCp: a }, { scoreCp: b }, 'white', 'b1c3').quality;
  test('uses the change in winning chances for both colours', () => {
    expect(winPercent(0)).toBe(50);
    expect(quality(0, -300)).toBe('blunder');
    expect(quality(1000, 700)).toBe('good');
    expect(quality(0, -60)).toBe('normal');
    expect(quality(0, -120)).toBe('bad');
    expect(assessMove({ scoreCp: 0 }, { scoreCp: 300 }, 'black', 'b8c6').quality).toBe('blunder');
    expect(assessMove({ scoreCp: 600 }, { scoreCp: -600 }, 'white', 'b1c3').lossCp).toBe(1200);
  });

  test('the principal move never incurs a loss and mate is not a fixed 800 cp penalty', () => {
    const forced = { scoreCp: 10000, mateIn: 4 };
    expect(assessMove({ scoreCp: 631, bestMove: 'b8c6' }, forced, 'black', 'b8c6'))
      .toMatchObject({ quality: 'excellent', lossCp: 0, moveAccuracy: 100 });
    expect(assessMove(forced, { scoreCp: 0 }, 'white', 'a1a2')).toMatchObject({ missedMate: true, quality: 'blunder' });
    expect(assessMove(forced, { scoreCp: 850 }, 'white', 'a1a2').quality).toBe('bad');
    expect(assessMove({ scoreCp: 1001 }, forced, 'black', 'b8c6').quality).toBe('normal');
  });

  test('weighted and harmonic means, including zero and no moves', () => {
    expect(moveAccuracy(0)).toBe(100);
    expect(moveAccuracy(10)).toBeCloseTo(64.58, 0);
    const moves = [100, 100, 50].map((moveAccuracy, i) => ({ moveAccuracy, color: i % 2 ? 'black' : 'white' })) as AnalyzedMove[];
    expect(gameAccuracy(moves, [50, 50, 50, 50], 'white')).toBe(71);
    expect(gameAccuracy(moves, [50, 50, 50, 10], 'white')).toBe(59);
    moves[2].moveAccuracy = 0;
    expect(gameAccuracy(moves, [50, 50, 50, 50], 'white')).toBe(25);
    expect(gameAccuracy([], [], 'black')).toBeNull();
  });
});

describe('Stockfish UCI responses', () => {
  // Replay the engine's stdout, including a split line, without requiring a local binary.
  function scriptedEngine(...lines: string[]) {
    const engine = new AnalysisEngine({ stockfishPath: 'unused' });
    const commands: string[] = [];
    engine['isProcessUsable'] = () => true;
    engine['safeWrite'] = command => {
      commands.push(command);
      if (command === 'isready') engine['handleStdoutChunk'](Buffer.from('readyok\n'));
      if (!command.startsWith('go ')) return;
      const output = Buffer.from(lines.join('\r\n') + '\r\n');
      engine['handleStdoutChunk'](output.subarray(0, 9));
      engine['handleStdoutChunk'](output.subarray(9));
    };
    return { engine, commands };
  }

  test('keeps the last exact PV together, clears a prior mate and flips Black scores', async () => {
    const { engine, commands } = scriptedEngine(
      'info depth 10 score mate 4 pv g8f6',
      'info depth 11 multipv 1 score cp 36 nodes 31590 pv e7e5 g1f3',
      'info depth 12 score cp 40 lowerbound nodes 42500 pv g8f6',
      'info depth 13 currmove c7c5 currmovenumber 1',
      'bestmove g8f6',
    );
    const fen = game('e4').moveHistory[0].FEN;
    const result = await engine.evaluateFen({ fen, nodes: 50000, moveTimeMs: 200 });
    expect(result).toMatchObject({ bestMove: 'e7e5', depth: 11, nodes: 31590, scoreCp: -36 });
    expect(result.mateIn).toBeUndefined();
    expect(commands).toContain('go nodes 50000 movetime 200');
  });

  test('rejects a bound without an exact evaluation instead of reporting equality', async () => {
    const { engine } = scriptedEngine('info depth 8 score cp -32 upperbound pv d2d4', 'bestmove d2d4');
    await expect(engine.evaluateFen({ fen: INITIAL_FEN })).rejects.toThrow('no exact principal variation');
  });

  test('orders puzzle variations, restores MultiPV and normalizes mate for Black', async () => {
    const { engine, commands } = scriptedEngine(
      'info depth 10 multipv 2 score cp 24 pv e7e5',
      'info depth 10 multipv 1 score mate 3 pv g8f6',
      'bestmove g8f6',
    );
    const fen = game('e4').moveHistory[0].FEN;
    const moves = await engine.evaluateFenTopMoves({ fen, multiPv: 2 });
    expect(moves.map(move => move.uci)).toEqual(['g8f6', 'e7e5']);
    expect(moves[0].mateIn).toBe(-3);
    expect(moves[1].scoreCp).toBe(-24);
    expect(commands.slice(-2)).toEqual(['setoption name MultiPV value 1', 'isready']);
  });
});

test('a complete preview precedes the full review and shared positions are refined only once', async () => {
  const calls: Array<Parameters<AnalysisEngine['evaluateFen']>[0]> = [];
  const input = game('f3 e5 g4 Qh4#');
  const results: EngineEvaluation[] = [
    { scoreCp: 30, bestMove: 'e2e4' }, { scoreCp: -80, bestMove: 'e7e5' },
    { scoreCp: -80, bestMove: 'e2e4' }, { scoreCp: -10000, mateIn: -1, bestMove: 'd8h4' },
  ];
  const stages: string[] = [];
  const report = await reviewGame({ async evaluateFen(request) {
    calls.push(request);
    if (request.nodes === reviewLimits.preview.nodes) return { scoreCp: 0 };
    return results[request.moves!.length];
  } }, input, async (current, total, stage, preview) => {
    if (current === 0) stages.push(stage);
    if (!preview) return;
    expect(calls).toHaveLength(4);
    expect([stage, current, total]).toEqual(['quick', 0, 5]);
    expect(preview.graph).toHaveLength(5);
    expect(preview.moves.map(m => m.notation)).toEqual(['f3', 'e5', 'g4', 'Qh4#']);
    expect(preview.graph[0].score).toBe(0);
    expect(preview.graph[4].terminal).toBe('checkmate');
    stages.push('published');
  });
  expect(stages).toEqual(['preview', 'quick', 'published', 'deep']);
  expect(calls[3].moves).toEqual(['f2f3', 'e7e5', 'g2g4']);
  expect(calls.map(c => c.nodes)).toEqual(
    [reviewLimits.preview, reviewLimits.quick, reviewLimits.deep].flatMap(limit => Array(4).fill(limit.nodes)),
  );
  expect(calls.filter(c => c.newGame)).toHaveLength(2);
  expect(report.graph[0].score).toBe(0.3);
  expect(report.summary.keyMomentPly).toBe(3);
  expect(report.graph[4]).toMatchObject({ terminal: 'checkmate', mateIn: 0 });
  expect(report.moves[3].notation).toBe('Qh4#');
  expect(report.counters.black.accuracy).toBe(100);
  expect(report.counters.black.bestMoves).toBe(2);
  expect(report.counters.black.phases.opening).toBe(100);
});

test('a quiet one-ply game skips deep review and has no score for Black', async () => {
  let calls = 0;
  const report = await reviewGame({ async evaluateFen(request) {
    calls++;
    return { scoreCp: 30, bestMove: request.moves?.length ? 'c7c5' : 'e2e4' };
  } }, game('e4'), async () => {});
  expect(calls).toBe(4);
  expect(report.counters.white.accuracy).toBe(100);
  expect(report.counters.black.accuracy).toBeNull();
  expect(report.counters.black.averageLossCp).toBeNull();
});

test('a failed short search cannot publish a partial report or block the full analysis', async () => {
  let previews = 0;
  const report = await reviewGame({ async evaluateFen(request) {
    if (request.nodes === reviewLimits.preview.nodes && request.moves?.length) {
      throw new Error('Stockfish returned no exact principal variation');
    }
    return { scoreCp: 30, bestMove: request.moves?.length ? 'c7c5' : 'e2e4' };
  } }, game('e4'), async (_, __, ___, preview) => {
    if (preview) previews++;
  });
  expect(previews).toBe(0);
  expect(report.moves[0].notation).toBe('e4');
  expect(report.graph).toHaveLength(2);
});
