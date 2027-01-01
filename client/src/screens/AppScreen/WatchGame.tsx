import { memo, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChessBoard } from "react-chessboard-ui";
import { getChessboardConfig } from "../../components/ChessBoardConfigs/ChessBoardConfigs";
import { useAppearance } from "../../hooks/useAppearance";
import type { ChessColor, GameState, MoveData } from "../../types";
import { getClockTime } from "../../utils/getClockTime";

function moveLabel(move: MoveData) {
  const square = ([x, y]: [number, number]) => "abcdefgh"[x] + String(8 - y);
  return square(move.from) + "–" + square(move.to);
}

const ignore = () => {};

// Server FEN also covers joining mid-game, rollbacks and missed moves after reconnect.
const WatchBoard = memo(function WatchBoard({ fen, last }: { fen: string; last?: MoveData }) {
  const { chessboardTheme } = useAppearance();
  const container = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(0);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setSize(Math.floor(entry.contentRect.width / 8)));
    observer.observe(container.current!);
    return () => observer.disconnect();
  }, []);
  const config = useMemo(() => ({
    ...getChessboardConfig(chessboardTheme), squareSize: size, showMovesTrail: false,
  }), [size, chessboardTheme]);

  return (
    <div ref={container} className="pointer-events-none mx-auto flex aspect-square w-full justify-center overflow-hidden rounded-lg">
      {size > 0 && <ChessBoard viewOnly FEN={fen} config={config} onChange={ignore} onEndGame={ignore}
        moveHighlight={last ? [last.from, last.to] : undefined} />}
    </div>
  );
});

type Props = { game: GameState; unavailable: boolean; connected: boolean; failed: boolean };

export function WatchGame({ game, unavailable, connected, failed }: Props) {
  const { t } = useTranslation();
  const ready = game.isSpectator && game.gameStarted;
  const live = ready && connected && !game.spectatorPaused && !game.gameEnded;
  const winner = game.gameResult?.winColor;
  const result = winner === "white" ? t("watch.whiteWins") : winner === "black" ? t("watch.blackWins") : t("profile.draw");
  const status = game.gameEnded ? result : failed ? t("game.connectionLost")
    : !connected || !ready ? t("app.connectingToGame") : game.spectatorPaused ? t("watch.paused")
    : t(game.currentPlayer === "white" ? "quick.white" : "quick.black");

  function player(color: ChessColor) {
    const white = color === "white";
    const seat = white ? game.player : game.opponent;
    const seconds = white ? game.timer?.whiteTime : game.timer?.blackTime;
    const active = live && game.currentPlayer === color;
    return (
      <div className="flex h-14 items-center gap-3 px-1">
        <span className={`size-4 shrink-0 rounded-full border border-white/60 ${white ? "bg-white" : "bg-black"}`}
          aria-label={t(white ? "analysis.white" : "analysis.black")} role="img" />
        <span className="min-w-0 flex-1 truncate font-semibold">{seat?.userName}</span>
        {seconds != null && <span className={`rounded-lg border px-4 py-1 text-xl font-bold tabular-nums ${active
          ? "border-indigo-400/70 bg-indigo-600 text-white" : "border-white/10 bg-white/5 text-white/75"}`}>
          {getClockTime(Math.max(0, seconds)).join(":")}
        </span>}
      </div>
    );
  }

  return (
    <main className="flex h-[100dvh] flex-col overflow-y-auto bg-back-primary px-3 text-white">
      <section className="mx-auto my-auto w-full py-3" style={{ maxWidth: "clamp(280px, 100dvh - 244px, 800px)" }}>
        <header className="mb-1 flex items-center justify-between gap-2">
          <a href="/create-room" className="flex min-h-11 items-center gap-2 px-1 text-sm font-medium text-white/75 hover:text-white">
            <span aria-hidden="true">←</span> {t("common.leave")}
          </a>
          <span className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-sm font-semibold ${live
            ? "border-emerald-300/20 bg-emerald-300/10 text-emerald-300" : "border-white/15 text-white/75"}`}>
            {live && <span className="size-2 rounded-full bg-current motion-safe:animate-pulse" />}
            {live ? t("watch.live") : t("watch.title")}
          </span>
        </header>
        {ready && !unavailable && <>
          {player("black")}
          <WatchBoard fen={game.currentFEN} last={game.moveHistory[game.moveHistory.length - 1]} />
          {player("white")}
        </>}
        <div className="mt-1 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm">
          <strong role="status">{unavailable ? t("watch.unavailable") : status}</strong>
          {failed && !unavailable && <button className="cursor-pointer text-indigo-300" onClick={() => location.reload()}>{t("watch.retry")}</button>}
          {ready && !failed && !unavailable && game.moveHistory.length > 0 && (
            <span className="flex gap-2 text-white/70">
              {game.moveHistory.slice(-2).map((move, i) => <span key={i}>{moveLabel(move)}</span>)}
            </span>
          )}
        </div>
      </section>
    </main>
  );
}
