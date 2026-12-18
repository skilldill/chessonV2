import { useEffect, useMemo } from "react";
import { useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ChessBoard } from "react-chessboard-ui";
import { CHESSBOARD_THEMES } from "../../components/ChessBoardConfigs/ChessBoardConfigs";
import { GameScreenControls } from "../../components/GameScreenControls/GameScreenControls";
import { HistoryMoves } from "../../components/HistoryMoves/HistoryMoves";
import { useAppearance } from "../../hooks/useAppearance";
import { useCellSize } from "../../hooks/useCellSize";
import { usePuzzle } from "../../hooks/usePuzzle";
import { usePuzzleSeries } from "../../hooks/usePuzzleSeries";
import type { MoveData } from "../../types";

import AiIconPNG from "../../assets/ai-icon.png";
import CrossMarkRedPNG from "../../assets/cross-mark.png";

export function PuzzleScreen() {
  const { t } = useTranslation();
  const { puzzleId } = useParams<{ puzzleId: string }>();
  const cellSize = useCellSize();
  const { chessboardTheme } = useAppearance();
  const themeConfig = CHESSBOARD_THEMES[chessboardTheme];
  const { series, advance, leave: handleLeave, onInvalidPuzzle, error: pickError } = usePuzzleSeries(puzzleId);
  const {
    status,
    error,
    puzzle,
    boardFen,
    playerColor,
    movesHistory,
    externalChangeMove,
    hintArrow,
    boardResetVersion,
    message,
    isLocked,
    isSolved,
    submitMove,
    requestHint,
    reload,
  } = usePuzzle(puzzleId, { onInvalidPuzzle });

  const reverseBoard = playerColor === "black";
  const initialBoardFen = boardFen || puzzle?.initialFEN || "";
  const mappedHintArrow = useMemo(() => {
    if (!hintArrow) {
      return [];
    }

    if (playerColor !== "black") {
      return [{ start: hintArrow.from, end: hintArrow.to }];
    }

    return [{ start: reverseCoords(hintArrow.from), end: reverseCoords(hintArrow.to) }];
  }, [hintArrow, playerColor]);

  useEffect(() => {
    if (message !== "solved" || puzzle?.id !== puzzleId) return;

    const timer = window.setTimeout(() => void advance(true), 1000);
    return () => window.clearTimeout(timer);
  }, [advance, message, puzzle?.id, puzzleId]);

  const hintControl = useMemo(() => ({
    content: <img src={AiIconPNG} alt={t("puzzles.controls.hint")} height={18} width={18} />,
    onClick: requestHint,
    tooltip: t("puzzles.controls.hint"),
    withoutApprove: true,
  }), [requestHint, t]);

  const nextControl = useMemo(() => ({
    content: <span className="text-xl leading-none text-white">›</span>,
    onClick: () => void advance(false),
    tooltip: t("puzzles.controls.next"),
    withoutApprove: true,
  }), [advance, t]);

  const leaveControl = useMemo(() => ({
    content: <img src={CrossMarkRedPNG} alt={t("puzzles.controls.leave")} height={18} width={18} />,
    onClick: handleLeave,
    tooltip: t("puzzles.controls.leave"),
    withoutApprove: true,
  }), [handleLeave, t]);

  const activeControls = useMemo(
    () => [hintControl, nextControl, leaveControl],
    [hintControl, leaveControl, nextControl],
  );

  if (pickError) {
    return (
      <div role="alert" className="flex h-screen flex-col items-center justify-center gap-5 p-6 text-center text-white">
        <p>{pickError}</p>
        <button type="button" className="rounded-xl bg-white/10 px-5 py-3" onClick={handleLeave}>
          {t("puzzles.backToPuzzles")}
        </button>
      </div>
    );
  }

  if (status === "loading" || status === "idle") {
    return (
      <div className="flex h-screen items-center justify-center bg-back-primary text-white">
        <div className="h-12 w-12 animate-spin rounded-full border-4 border-[#58C4A7] border-t-transparent" />
      </div>
    );
  }

  if (status === "error" || !puzzle) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-4 bg-back-primary p-4 text-center text-white">
        <div className="rounded-lg border border-red-400/25 bg-red-500/10 p-4 text-sm text-red-100">
          {error || t("puzzles.notFound")}
        </div>
        <button className="rounded-md bg-white px-4 py-2 text-sm font-semibold text-black" onClick={() => void reload()}>
          {t("puzzles.retry")}
        </button>
        <button type="button" onClick={handleLeave}>{t("puzzles.backToPuzzles")}</button>
      </div>
    );
  }

  return (
    <div className="grid grid-rows-[1fr_56px] h-full bg-back-primary" style={{ height: window.innerHeight }}>
      <button type="button" onClick={handleLeave} aria-label={t("puzzles.backToPuzzles")}
        className="fixed top-3 left-3 z-30 flex cursor-pointer items-center gap-2 rounded-xl border border-white/10 bg-black/70 px-3 py-2 text-sm font-medium text-white hover:bg-zinc-800">
        <span aria-hidden="true">←</span>
        {series.mode === "progressive" && <span>№ {series.solved + 1} ·</span>}
        {t(`puzzles.mode.${puzzle.difficulty}`)}
      </button>
      <div className="flex flex-col h-full justify-center">
        <HistoryMoves moves={movesHistory} />
        <div className="relative">
          <ChessBoard
            key={`puzzle-board-${boardResetVersion}`}
            FEN={initialBoardFen}
            onChange={(moveData) => submitMove(moveData as MoveData)}
            onEndGame={() => undefined}
            reversed={reverseBoard}
            viewOnly={isLocked || isSolved}
            change={externalChangeMove}
            playerColor={playerColor}
            moveArrows={mappedHintArrow}
            config={{
              squareSize: cellSize,
              ...themeConfig,
            }}
          />

          {message === "incorrect" && (
            <div className="absolute inset-x-4 top-4 z-50 rounded-md border border-red-300/30 bg-red-500/90 px-4 py-3 text-center text-sm font-semibold text-white shadow-lg">
              {t("puzzles.incorrectMove")}
            </div>
          )}
        </div>
      </div>

      <div className="p-[12px] flex justify-center">
        {!isSolved && (
          <GameScreenControls
            controls={activeControls}
            notActiveControls={[]}
            highlightsControls={activeControls}
            offeredDraw={false}
            onAcceptDraw={() => undefined}
            onDeclineDraw={() => undefined}
          />
        )}
      </div>
    </div>
  );
}

function reverseCoords(coords: [number, number]): [number, number] {
  return [7 - coords[0], 7 - coords[1]];
}

export default PuzzleScreen;
