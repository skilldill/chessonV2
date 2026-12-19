import { useMemo } from "react";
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
  const compact = window.innerHeight - window.innerWidth < 280;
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

  const hintControl = useMemo(() => ({
    content: <img src={AiIconPNG} alt={t("puzzles.controls.hint")} height={18} width={18} />,
    onClick: requestHint,
    tooltip: t("puzzles.controls.hint"),
    withoutApprove: true,
  }), [requestHint, t]);

  const skipControl = useMemo(() => ({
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

  const solvedControls = useMemo(() => [{
    content: (
      <span className="flex h-16 items-center gap-3 whitespace-nowrap rounded-full bg-indigo-600 px-6 text-base font-semibold text-white hover:bg-indigo-500">
        {t("puzzles.nextPuzzle")}
        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 12h16m-7-7 7 7-7 7" />
        </svg>
      </span>
    ),
    onClick: () => void advance(true),
    withoutApprove: true,
  }], [advance, t]);

  const activeControls = useMemo(
    () => [hintControl, skipControl, leaveControl],
    [hintControl, leaveControl, skipControl],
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
      <div className="relative self-center">
        {message === "solved" && (
          <div role="status" className={`flex items-center justify-center gap-2 font-semibold text-emerald-300 ${
            compact ? "fixed right-3 top-3 h-10 text-base" : "absolute inset-x-0 bottom-full mb-3 text-xl"
          }`}>
            <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="m5 12 4 4L19 6" />
            </svg>
            {t("puzzles.correct")}
          </div>
        )}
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
        <GameScreenControls
          isNotActive={isSolved}
          keepButtonsOpen={isSolved}
          controls={activeControls}
          highlightsControls={isSolved ? [] : activeControls}
          notActiveControls={solvedControls}
          offeredDraw={false}
          onAcceptDraw={() => undefined}
          onDeclineDraw={() => undefined}
        />
      </div>
    </div>
  );
}

function reverseCoords(coords: [number, number]): [number, number] {
  return [7 - coords[0], 7 - coords[1]];
}

export default PuzzleScreen;
