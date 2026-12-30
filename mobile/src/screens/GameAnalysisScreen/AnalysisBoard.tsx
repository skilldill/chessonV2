import { memo, useMemo, useState } from "react";
import { ChessBoard, FENtoGameState, type MoveData } from "react-chessboard-ui";
import { getChessboardConfig } from "../../components/ChessBoardConfigs/ChessBoardConfigs";
import { useAppearance } from "../../hooks/useAppearance";
import type { AnalyzedMove, GameAnalysisResult } from "../../types/analysis";

type Position = {
  ply: number;
  baseFen: string;
  reset: number;
  change?: { move: MoveData; withTransition: boolean };
};

function navigate(previous: Position, moves: AnalyzedMove[], ply: number, fen: string): Position {
  const forward = ply > previous.ply;
  const step = moves[Math.max(ply, previous.ply) - 1];
  // A single piece can slide both ways. Restore the exact position for captures
  // (including en passant), castling, promotion and jumps through the chart.
  if (Math.abs(ply - previous.ply) === 1 && !/[x=O]/.test(step.notation)) {
    const [x, y] = step.from;
    const figure = FENtoGameState(step.fenBefore).boardState[y]?.[x]?.figure;
    if (figure) {
      const from = forward ? step.from : step.to;
      const to = forward ? step.to : step.from;
      return {
        ...previous, ply,
        change: { move: { from: [...from], to: [...to], figure: { type: figure.type, color: figure.color } }, withTransition: true },
      };
    }
  }

  // A jump back to the original FEN would otherwise be ignored by the library.
  return { ply, baseFen: fen, reset: previous.reset + Number(previous.baseFen === fen) };
}

const ignore = () => {};

export const AnalysisBoard = memo(function AnalysisBoard({ analysis, move, before, size }: {
  analysis: GameAnalysisResult;
  move: AnalyzedMove | null;
  before: boolean;
  size: number;
}) {
  const { chessboardTheme } = useAppearance();
  const config = useMemo(() => ({
    ...getChessboardConfig(chessboardTheme),
    squareSize: size,
    showMovesTrail: false,
    arrowColor: "oklch(79.2% 0.209 151.711)",
  }), [chessboardTheme, size]);
  const ply = move ? move.ply - Number(before) : 0;
  const fen = move ? (before ? move.fenBefore : move.fenAfter) : analysis.initialFEN;
  const suggestion = move ? (before ? move.bestMove : move.nextBestMove) : analysis.moves[0]?.bestMove;
  const [position, setPosition] = useState<Position>({ ply, baseFen: fen, reset: 0 });
  if (position.ply !== ply) {
    setPosition(navigate(position, analysis.moves, ply, fen));
  }

  return (
    <div className="mx-auto w-fit overflow-hidden rounded-md">
      <ChessBoard
        key={position.reset}
        FEN={position.baseFen}
        change={position.change}
        viewOnly
        onChange={ignore}
        onEndGame={ignore}
        arrows={suggestion?.uci ? [{ start: suggestion.from, end: suggestion.to }] : []}
        moveHighlight={move ? [move.from, move.to] : undefined}
        config={config}
      />
    </div>
  );
});
