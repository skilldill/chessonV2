import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChessBoard } from "react-chessboard-ui";
import { getChessboardConfig } from "../../components/ChessBoardConfigs/ChessBoardConfigs";
import { useAppearance } from "../../hooks/useAppearance";
import { usePuzzle } from "../../hooks/usePuzzle";
import type { MoveData } from "../../types";
import { getRecentPuzzleIds, rememberRecentPuzzleId } from "../../utils/recentPuzzles";

// Keep the round local: switching puzzles must never navigate away from matchmaking.
export function WarmupPuzzles() {
  const { t } = useTranslation();
  const { chessboardTheme } = useAppearance();
  const [exclude, setExclude] = useState(getRecentPuzzleIds);
  const [unavailable, setUnavailable] = useState(false);
  const invalid = useRef(0);

  const onInvalidPuzzle = useCallback((id: string, missing = false) => {
    // A small pool may be entirely in recent history. Keep the current puzzle excluded if possible.
    if (missing && exclude.length && !invalid.current) setExclude(previous => previous.length > 1 ? previous.slice(-1) : []);
    else if (missing || ++invalid.current >= 3) setUnavailable(true);
    else setExclude(previous => [...previous, id]);
  }, [exclude.length]);

  const { status, puzzle, playerColor, message, hintArrow, isLocked, isSolved, boardFen,
    boardResetVersion, externalChangeMove, requestHint, submitMove, reload } = usePuzzle("random", {
      randomExclude: exclude.join(","), onInvalidPuzzle,
    });
  const board = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(0);

  useEffect(() => {
    if (status !== "ready" || !puzzle || !board.current) return;
    invalid.current = 0;
    rememberRecentPuzzleId(puzzle.id);
    const observer = new ResizeObserver(([entry]) => setSize(entry.contentRect.width));
    observer.observe(board.current);
    return () => observer.disconnect();
  }, [puzzle, status]);

  if (unavailable || status === "error") return (
    <div className="flex flex-col items-center gap-4 py-12 text-center text-sm text-zinc-300">
      <p>{t("quick.unavailable")}</p>
      <button type="button" className="cursor-pointer rounded-xl bg-white/10 px-5 py-3"
        onClick={() => { invalid.current = 0; setUnavailable(false); void reload(); }}>
        {t("puzzles.retry")}
      </button>
    </div>
  );
  if (status !== "ready" || !puzzle) return (
    <div aria-hidden="true" className="mx-auto my-16 size-8 animate-spin rounded-full border-2 border-indigo-300 border-t-transparent" />
  );
  const next = () => setExclude(previous => [...previous, puzzle.id].slice(-30));
  const reversed = playerColor === "black";
  const point = ([x, y]: [number, number]): [number, number] => reversed ? [7 - x, 7 - y] : [x, y];

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2 text-sm sm:text-base">
        <h1 className="font-semibold">{t("quick.warmup")}</h1>
        <span className={isSolved ? "font-semibold text-emerald-300" : "text-zinc-300"} role="status">
          {isSolved ? t("puzzles.correct") : t(reversed ? "quick.black" : "quick.white")}
        </span>
      </div>
      <div ref={board} className="relative mx-auto aspect-square w-full max-w-[max(230px,calc(100dvh-244px))] overflow-hidden rounded-xl">
        {size > 0 && <ChessBoard
          key={boardResetVersion}
          FEN={boardFen || puzzle.initialFEN}
          playerColor={playerColor}
          reversed={reversed}
          viewOnly={isLocked || isSolved}
          onChange={move => submitMove(move as MoveData)}
          onEndGame={() => undefined}
          change={externalChangeMove}
          moveArrows={hintArrow ? [{ start: point(hintArrow.from), end: point(hintArrow.to) }] : []}
          config={{ squareSize: size / 8, ...getChessboardConfig(chessboardTheme) }}
        />}
        {message === "incorrect" && (
          <div role="status" className="absolute inset-x-4 top-4 z-50 rounded-lg bg-red-500/95 px-3 py-2 text-center font-medium">
            {t("puzzles.incorrectMove")}
          </div>
        )}
      </div>
      <div className="flex gap-3 text-sm font-semibold sm:text-base">
        {!isSolved && <button type="button" onClick={requestHint} disabled={isLocked}
          className="min-h-12 flex-1 cursor-pointer rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 disabled:opacity-50">
          {t("puzzles.controls.hint")}
        </button>}
        <button type="button" onClick={next}
          className="min-h-12 flex-1 cursor-pointer rounded-xl bg-indigo-600 px-2 hover:bg-indigo-500">
          {isSolved ? t("puzzles.nextPuzzle") : t("puzzles.controls.next")} <span aria-hidden="true">→</span>
        </button>
      </div>
    </section>
  );
}
