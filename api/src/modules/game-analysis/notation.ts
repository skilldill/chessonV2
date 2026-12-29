import { Chess, type Move, type Square } from 'chess.js';
import type { AnalysisBestMove, AnalysisMoveData, FigureColor, Phase, Terminal } from './types';

type Coords = [number, number];

function square([x, y]: Coords): Square {
  if (![x, y].every(n => Number.isInteger(n) && n >= 0 && n < 8)) throw new Error('Invalid square');
  return (`${'abcdefgh'[x]}${8 - y}`) as Square;
}

function coords(s: string): Coords {
  return [s.charCodeAt(0) - 97, 8 - Number(s[1])];
}

const promotions: Record<string, string> = { queen: 'q', rook: 'r', bishop: 'b', knight: 'n' };

// Legacy room data may encode long castling as e1-b1/e8-b8 and a promotion
// either as the promoted piece or as a pawn with its destination in the FEN.
function play(board: Chess, move: AnalysisMoveData): Move {
  const from = square(move.from);
  let to = square(move.to);
  const piece = board.get(from);
  if (piece?.type === 'k' && from[0] === 'e' && to[0] === 'b' && from[1] === to[1]) {
    to = ('c' + from[1]) as Square;
  }
  let promotion;
  if (piece?.type === 'p' && (to[1] === '1' || to[1] === '8')) {
    promotion = promotions[move.figure.type];
    if (!promotion) {
      const row = move.FEN.split(' ')[0]?.split('/')[move.to[1]];
      promotion = row?.replace(/[1-8]/g, n => '.'.repeat(Number(n)))[move.to[0]]?.toLowerCase();
    }
  }
  return board.move({ from, to, promotion });
}

export function resolveRoomFen(fen: string, move: AnalysisMoveData) {
  return play(new Chess(fen), move).after;
}

export function bestMove(uci: string | undefined, fen: string): AnalysisBestMove | undefined {
  if (!uci) return;
  const board = new Chess(fen);
  const move = board.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  return { uci, from: coords(move.from), to: coords(move.to), notation: move.san };
}

function phaseFor(fen: string, previous: Phase): Phase {
  const ranks = fen.split(' ')[0].split('/');
  const pieces = ranks.join('').match(/[nbrq]/gi)?.length ?? 0;
  if (previous === 'endgame' || pieces <= 6) return 'endgame';
  if (previous === 'middlegame' || pieces <= 10 ||
      (ranks[0].match(/[a-z]/g)?.length ?? 0) < 4 ||
      (ranks[7].match(/[A-Z]/g)?.length ?? 0) < 4) return 'middlegame';
  return 'opening';
}

export type ReplayedMove = ReturnType<typeof replayGame>['moves'][number];

export function replayGame(initialFEN: string, history: AnalysisMoveData[]) {
  const board = new Chess(initialFEN);
  const start = board.fen();
  let phase: Phase = 'opening';
  const moves = history.map((entry, index) => {
    const moveNumber = board.moveNumber();
    let m: Move;
    try {
      m = play(board, entry);
    } catch {
      // Only accept a historical fallback if a legal move reproduces the layout.
      const layout = entry.FEN?.split(' ')[0];
      const found = board.moves({ verbose: true }).find(candidate => candidate.after.split(' ')[0] === layout);
      if (!found) throw new Error(`Cannot reconstruct move at ply ${index + 1}`);
      m = board.move(found);
    }
    const color: FigureColor = m.color === 'w' ? 'white' : 'black';
    phase = phaseFor(m.before, phase);
    return {
      moveNumber, color, phase, uci: m.lan, notation: m.san,
      from: coords(m.from), to: coords(m.to), fenBefore: m.before, fenAfter: m.after,
    };
  });

  let terminal: Terminal | undefined;
  if (board.isCheckmate()) terminal = 'checkmate';
  else if (board.isStalemate()) terminal = 'stalemate';
  else if (board.isInsufficientMaterial()) terminal = 'insufficient';
  else if (board.isThreefoldRepetition()) terminal = 'repetition';
  else if (board.isDrawByFiftyMoves()) terminal = 'fiftyMoves';

  return { initialFEN: start, moves, terminal };
}
