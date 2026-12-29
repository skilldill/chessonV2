import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useHistory, useParams } from "react-router-dom";
import { ChessBoard } from "react-chessboard-ui";
import { AnalysisEvaluationChart } from "../../components/AnalysisEvaluationChart/AnalysisEvaluationChart";
import { getChessboardConfig } from "../../components/ChessBoardConfigs/ChessBoardConfigs";
import { useAppearance } from "../../hooks/useAppearance";
import { useCreateRoom } from "../../hooks/useCreateRoom";
import { useGameAnalysis } from "../../hooks/useGameAnalysis";
import { useScreenSize } from "../../hooks/useScreenSize";
import { KeyMomentCard, MoveCell, PositionDetails, Statistics } from "./ReviewPanels";
import type { AnalyzedMove, MoveQuality } from "../../types/analysis";
import type { BotDifficulty, BotPlayerColor } from "../../components/BotDifficultyModal/BotDifficultyModal";

const FILTERS: Array<{ value: MoveQuality | "all"; labelKey: string }> = [
  { value: "all", labelKey: "analysis.filter.all" },
  { value: "blunder", labelKey: "analysis.filter.blunder" },
  { value: "bad", labelKey: "analysis.filter.bad" },
  { value: "normal", labelKey: "analysis.filter.normal" },
  { value: "good", labelKey: "analysis.filter.good" },
  { value: "excellent", labelKey: "analysis.filter.excellent" },
];

export function GameAnalysisScreen() {
  const { t } = useTranslation();
  const { gameId } = useParams<{ gameId: string }>();
  const history = useHistory();
  const screenSize = useScreenSize();
  const { chessboardTheme } = useAppearance();
  const chessboardConfig = getChessboardConfig(chessboardTheme);
  const { status, progress, analysis, error, retry } = useGameAnalysis(gameId);
  const { createRoom, isCreating, roomCreatingError } = useCreateRoom();
  const [before, setBefore] = useState(false);
  const [selectedPly, setSelectedPly] = useState<number | null>(null);
  const [filter, setFilter] = useState<MoveQuality | "all">("all");
  const [viewport, setViewport] = useState({ width: window.innerWidth, height: window.innerHeight });
  const [isCreateFromPositionOpen, setIsCreateFromPositionOpen] = useState(false);
  const [createFromPositionMode, setCreateFromPositionMode] = useState<"bot" | "friend">("bot");
  const [botDifficulty, setBotDifficulty] = useState<BotDifficulty>("medium");
  const [botPlayerColor, setBotPlayerColor] = useState<BotPlayerColor>("white");
  const [friendLinkStatus, setFriendLinkStatus] = useState<"idle" | "copied" | "failed">("idle");
  const historyListRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    localStorage.removeItem("gameData");
  }, []);

  const handleOpenCreateFromPosition = () => {
    setFriendLinkStatus("idle");
    setIsCreateFromPositionOpen(true);
  };

  const handleChangeCreateFromPositionMode = (mode: "bot" | "friend") => {
    setFriendLinkStatus("idle");
    setCreateFromPositionMode(mode);
  };

  const handlePlayBotFromPosition = () => {
    if (!selectedFen) return;

    createRoom({
      vsBot: true,
      botDifficulty,
      botMoveTimeMs: 800,
      timeMinutes: 10,
      incrementSeconds: 0,
      color: botPlayerColor,
      currentFEN: selectedFen,
    });
  };

  const handleCopyFriendRoomFromPosition = async () => {
    if (!selectedFen) return;

    const roomId = await createRoom(
      {
        timeMinutes: 10,
        incrementSeconds: 0,
        withAIhints: false,
        currentFEN: selectedFen,
      },
      { navigate: false },
    );

    if (!roomId) return;

    const gameUrl = `${window.location.origin}/game/${roomId}`;

    try {
      await navigator.clipboard.writeText(gameUrl);
      setFriendLinkStatus("copied");
      window.setTimeout(() => history.push(`/game/${roomId}`), 300);
    } catch {
      setFriendLinkStatus("failed");
    }
  };

  useEffect(() => {
    setSelectedPly(analysis?.summary.keyMomentPly ?? analysis?.moves.at(-1)?.ply ?? 0);
    setBefore(analysis?.summary.keyMomentPly != null);
  }, [analysis]);

  const selectMove = (ply: number, showBefore = false) => {
    setSelectedPly(ply);
    setBefore(showBefore);
  };

  useEffect(() => {
    if (!analysis) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof HTMLElement) {
        const tagName = target.tagName.toLowerCase();
        if (tagName === "input" || tagName === "textarea" || target.isContentEditable) {
          return;
        }
      }

      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") {
        return;
      }

      event.preventDefault();
      setBefore(false);
      setSelectedPly((current) => {
        const maxPly = analysis.moves.length;
        const currentPly = Math.max(0, (current ?? maxPly) - Number(before));
        return event.key === "ArrowLeft"
          ? Math.max(0, currentPly - 1)
          : Math.min(maxPly, currentPly + 1);
      });
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [analysis, before]);

  useEffect(() => {
    const handleResize = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const selectedMove = useMemo(
    () => analysis?.moves.find((move) => move.ply === selectedPly) ?? null,
    [analysis, selectedPly],
  );
  const selectedFen = selectedMove ? (before ? selectedMove.fenBefore : selectedMove.fenAfter) : analysis?.initialFEN;
  const positionPly = selectedMove ? selectedMove.ply - Number(before) : 0;
  const suggestion = selectedMove ? (before ? selectedMove.bestMove : selectedMove.nextBestMove) : analysis?.moves[0]?.bestMove;
  const bestMoveArrow = suggestion?.uci
    ? [{ start: suggestion.from, end: suggestion.to }]
    : [];
  const selectedMoveHighlight = selectedMove
    ? [selectedMove.from, selectedMove.to] as [[number, number], [number, number]]
    : undefined;
  const preferredBoardSize = screenSize === "S" ? 52 : screenSize === "M" ? 72 : 88;
  const verticalReserve = screenSize === "L" ? 230 : 180;
  const maxBoardSizeByHeight = Math.floor(Math.max(320, viewport.height - verticalReserve) / 8);
  const availableWidth = viewport.width >= 1024 ? (Math.min(1500, viewport.width - 64) - 20) * 5 / 9 : viewport.width - 48;
  const boardSize = Math.max(28, Math.min(preferredBoardSize, maxBoardSizeByHeight, Math.floor((availableWidth - 36) / 8)));
  const filteredMoves = useMemo(() => {
    if (!analysis) return [];
    if (filter === "all") return analysis.moves;
    return analysis.moves.filter((move) => move.quality === filter);
  }, [analysis, filter]);
  const groupedMoves = useMemo(() => groupMovesByNumber(filteredMoves), [filteredMoves]);
  const keyMomentMove = useMemo(
    () => analysis?.moves.find((move) => move.ply === analysis.summary.keyMomentPly) ?? null,
    [analysis],
  );

  useEffect(() => {
    if (selectedPly === null) {
      return;
    }

    const selectedMoveElement = historyListRef.current?.querySelector<HTMLElement>(
      `[data-analysis-ply="${selectedPly}"]`,
    );

    const historyListElement = historyListRef.current;
    if (!historyListElement || !selectedMoveElement) {
      return;
    }

    const containerRect = historyListElement.getBoundingClientRect();
    const selectedRect = selectedMoveElement.getBoundingClientRect();
    const isAbove = selectedRect.top < containerRect.top;
    const isBelow = selectedRect.bottom > containerRect.bottom;

    if (!isAbove && !isBelow) {
      return;
    }

    const nextScrollTop = isAbove
      ? historyListElement.scrollTop + selectedRect.top - containerRect.top
      : historyListElement.scrollTop + selectedRect.bottom - containerRect.bottom;

    historyListElement.scrollTo({
      top: nextScrollTop,
      behavior: "smooth",
    });
  }, [groupedMoves, selectedPly]);

  if (status === "loading" || status === "running" || status === "idle") {
    return (
      <AnalysisPageShell>
        <div className="mx-auto flex min-h-[70vh] w-full max-w-xl flex-col items-center justify-center gap-5 text-center">
          <div className="h-12 w-12 animate-spin rounded-full border-4 border-[#4F39F6] border-t-transparent" />
          <div>
            <h1 className="text-xl font-semibold text-white">{t("analysis.title")}</h1>
            <p className="mt-2 text-sm text-white/60">
              {progress?.total
                ? t(progress.stage === "deep" ? "analysis.refining" : "analysis.loadingProgress", { current: progress.current, total: progress.total })
                : t("analysis.loading")}
            </p>
          </div>
          <div className="h-2 w-full max-w-sm overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-[#4F39F6] transition-all duration-300"
              style={{
                width: progress?.total ? `${Math.round((progress.current / progress.total) * 100)}%` : "12%",
              }}
            />
          </div>
        </div>
      </AnalysisPageShell>
    );
  }

  if (status === "failed") {
    return (
      <AnalysisPageShell>
        <div className="mx-auto flex min-h-[70vh] w-full max-w-xl flex-col items-center justify-center gap-4 text-center">
          <h1 className="text-xl font-semibold text-white">{t("analysis.failedTitle")}</h1>
          <p className="text-sm text-white/60">{error || t("analysis.failedText")}</p>
          <button
            type="button"
            onClick={retry}
            className="rounded-md bg-[#4F39F6] px-5 py-3 text-sm font-semibold text-white transition active:scale-95"
          >
            {t("analysis.retry")}
          </button>
        </div>
      </AnalysisPageShell>
    );
  }

  if (!analysis) {
    return null;
  }

  return (
    <AnalysisPageShell>
      <div className="mx-auto grid w-full max-w-[1500px] gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(390px,1fr)] lg:items-start">
        <section className="flex min-w-0 flex-col gap-4">
          <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
            <PositionDetails move={selectedMove} before={before} setBefore={setBefore} />
            {selectedFen && (
              <div className="mx-auto w-fit overflow-hidden rounded-md">
                <ChessBoard
                  key={selectedFen}
                  FEN={selectedFen}
                  onChange={() => {}}
                  onEndGame={() => {}}
                  viewOnly={true}
                  moveArrows={bestMoveArrow}
                  moveHighlight={selectedMoveHighlight}
                  config={{
                    squareSize: boardSize,
                    ...chessboardConfig,
                    arrowColor: 'oklch(79.2% 0.209 151.711)'
                  }}
                />
              </div>
            )}
            <div className="mt-3 flex items-center justify-center gap-2">
              <button type="button" aria-label={t("analysis.previousMove")} disabled={!positionPly}
                onClick={() => selectMove(positionPly - 1)}
                className="size-11 shrink-0 cursor-pointer rounded-xl bg-white/10 text-2xl disabled:opacity-30">‹</button>
              <button
                type="button"
                onClick={handleOpenCreateFromPosition}
                className="rounded-md border border-[#4F39F6]/40 bg-[#4F39F6]/20 px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#4F39F6]/30 active:scale-[0.98]"
              >
                {t("analysis.createFromPosition")}
              </button>
              <button type="button" aria-label={t("analysis.nextMove")} disabled={positionPly === analysis.moves.length}
                onClick={() => selectMove(positionPly + 1)}
                className="size-11 shrink-0 cursor-pointer rounded-xl bg-white/10 text-2xl disabled:opacity-30">›</button>
            </div>
          </div>

          <AnalysisEvaluationChart
            points={analysis.graph}
            selectedPly={positionPly}
            onPointClick={(point) => selectMove(point.ply)}
          />
        </section>

        <aside className="flex min-w-0 flex-col gap-4">
          {keyMomentMove && (
            <KeyMomentCard
              move={keyMomentMove}
              onClick={() => selectMove(keyMomentMove.ply, true)}
            />
          )}

          <Statistics counters={analysis.counters} />

          <section className="rounded-2xl border border-white/10 bg-white/[0.04] p-3">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-white">{t("analysis.moveHistory")}</h2>
              <div className="flex flex-wrap gap-2">
                {FILTERS.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => setFilter(item.value)}
                    className={`rounded-md border px-3 py-1.5 text-sm font-semibold transition ${
                      filter === item.value
                        ? "border-[#4F39F6] bg-[#4F39F6] text-white"
                        : "border-white/10 bg-white/5 text-white/60 hover:bg-white/10"
                    }`}
                  >
                    {t(item.labelKey)}
                  </button>
                ))}
              </div>
            </div>

            <div ref={historyListRef} className="grid max-h-[680px] gap-2 overflow-y-auto pr-1">
              {groupedMoves.map((moveGroup) => (
                <MovePairRow
                  key={moveGroup.moveNumber}
                  moveNumber={moveGroup.moveNumber}
                  whiteMove={moveGroup.whiteMove}
                  blackMove={moveGroup.blackMove}
                  selectedPly={selectedPly}
                  onSelectMove={ply => selectMove(ply, ["blunder", "bad", "normal"].includes(analysis.moves[ply - 1].quality))}
                />
              ))}
            </div>
          </section>
        </aside>
      </div>

      <CreateFromPositionModal
        isOpen={isCreateFromPositionOpen}
        fen={selectedFen}
        mode={createFromPositionMode}
        botDifficulty={botDifficulty}
        botPlayerColor={botPlayerColor}
        isCreating={isCreating}
        error={roomCreatingError}
        friendLinkStatus={friendLinkStatus}
        onClose={() => setIsCreateFromPositionOpen(false)}
        onChangeMode={handleChangeCreateFromPositionMode}
        onChangeBotDifficulty={setBotDifficulty}
        onChangeBotPlayerColor={setBotPlayerColor}
        onPlayBot={handlePlayBotFromPosition}
        onCopyFriendLink={handleCopyFriendRoomFromPosition}
      />
    </AnalysisPageShell>
  );
}

function AnalysisPageShell({ children }: { children: ReactNode }) {
  return (
    <main className="min-h-[calc(100vh-77px)] bg-back-primary text-white">
      <div className="px-4 py-5 sm:px-6 lg:px-8">{children}</div>
    </main>
  );
}

function CreateFromPositionModal({
  isOpen,
  fen,
  mode,
  botDifficulty,
  botPlayerColor,
  isCreating,
  error,
  friendLinkStatus,
  onClose,
  onChangeMode,
  onChangeBotDifficulty,
  onChangeBotPlayerColor,
  onPlayBot,
  onCopyFriendLink,
}: {
  isOpen: boolean;
  fen?: string;
  mode: "bot" | "friend";
  botDifficulty: BotDifficulty;
  botPlayerColor: BotPlayerColor;
  isCreating: boolean;
  error: string | null;
  friendLinkStatus: "idle" | "copied" | "failed";
  onClose: () => void;
  onChangeMode: (mode: "bot" | "friend") => void;
  onChangeBotDifficulty: (difficulty: BotDifficulty) => void;
  onChangeBotPlayerColor: (color: BotPlayerColor) => void;
  onPlayBot: () => void;
  onCopyFriendLink: () => void;
}) {
  const { t } = useTranslation();
  const levels = [
    { key: "super_easy" as const, label: t("bot.super_easy.label"), subtitle: t("bot.super_easy.subtitle") },
    { key: "easy" as const, label: t("bot.easy.label"), subtitle: t("bot.easy.subtitle") },
    { key: "medium" as const, label: t("bot.medium.label"), subtitle: t("bot.medium.subtitle") },
    { key: "hard" as const, label: t("bot.hard.label"), subtitle: t("bot.hard.subtitle") },
  ];

  if (!isOpen) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/70 p-4 backdrop-blur-sm">
      <div className="mx-auto my-10 w-full max-w-lg rounded-lg border border-white/15 bg-[#121217] p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-lg font-semibold text-white">{t("analysis.createFromPosition")}</h3>
            <p className="mt-1 text-sm text-white/55">{t("analysis.createFromPositionTime")}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isCreating}
            className="rounded-md px-2 py-1 text-sm font-semibold text-white/55 transition hover:bg-white/10 hover:text-white"
          >
            {t("common.close")}
          </button>
        </div>

        {fen && (
          <div className="mt-4 rounded-md border border-white/10 bg-black/20 p-3">
            <div className="text-xs font-semibold uppercase tracking-wide text-white/35">{t("bot.fenLabel")}</div>
            <div className="mt-1 break-all text-sm text-white/70">{fen}</div>
          </div>
        )}

        <div className="mt-4 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onChangeMode("bot")}
            disabled={isCreating}
            className={`rounded-md border px-3 py-2 text-sm font-semibold transition active:scale-[0.98] disabled:opacity-50 ${
              mode === "bot"
                ? "border-[#4F39F6] bg-[#4F39F6]/20 text-white"
                : "border-white/10 bg-white/5 text-white/65 hover:bg-white/10"
            }`}
          >
            {t("analysis.createModeBot")}
          </button>
          <button
            type="button"
            onClick={() => onChangeMode("friend")}
            disabled={isCreating}
            className={`rounded-md border px-3 py-2 text-sm font-semibold transition active:scale-[0.98] disabled:opacity-50 ${
              mode === "friend"
                ? "border-[#4F39F6] bg-[#4F39F6]/20 text-white"
                : "border-white/10 bg-white/5 text-white/65 hover:bg-white/10"
            }`}
          >
            {t("analysis.createModeFriend")}
          </button>
        </div>

        {mode === "bot" ? (
          <div className="mt-4">
            <div className="mb-2 text-sm font-semibold text-white/70">{t("bot.title")}</div>
            <div className="grid gap-2">
              {levels.map((level) => (
                <button
                  key={level.key}
                  type="button"
                  onClick={() => onChangeBotDifficulty(level.key)}
                  disabled={isCreating}
                  className={`rounded-md border px-3 py-2 text-left transition active:scale-[0.98] disabled:opacity-50 ${
                    botDifficulty === level.key
                      ? "border-[#4F39F6] bg-[#4F39F6]/20 text-white"
                      : "border-white/10 bg-white/5 text-white/75 hover:bg-white/10"
                  }`}
                >
                  <div className="text-sm font-semibold">{level.label}</div>
                  <div className="mt-0.5 text-xs text-white/45">{level.subtitle}</div>
                </button>
              ))}
            </div>
            <div className="mt-4">
              <div className="mb-2 text-sm font-semibold text-white/70">{t("bot.playAs")}</div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onChangeBotPlayerColor("white")}
                  disabled={isCreating}
                  className={`rounded-md border px-3 py-2 text-sm font-semibold transition active:scale-[0.98] disabled:opacity-50 ${
                    botPlayerColor === "white"
                      ? "border-[#4F39F6] bg-[#4F39F6]/20 text-white"
                      : "border-white/10 bg-white/5 text-white/65 hover:bg-white/10"
                  }`}
                >
                  {t("bot.color.white")}
                </button>
                <button
                  type="button"
                  onClick={() => onChangeBotPlayerColor("black")}
                  disabled={isCreating}
                  className={`rounded-md border px-3 py-2 text-sm font-semibold transition active:scale-[0.98] disabled:opacity-50 ${
                    botPlayerColor === "black"
                      ? "border-[#4F39F6] bg-[#4F39F6]/20 text-white"
                      : "border-white/10 bg-white/5 text-white/65 hover:bg-white/10"
                  }`}
                >
                  {t("bot.color.black")}
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-4 rounded-md border border-white/10 bg-white/[0.03] p-3 text-sm text-white/60">
            {t("analysis.createFriendDescription")}
          </div>
        )}

        {error && (
          <div className="mt-4 rounded-md border border-red-400/30 bg-red-500/10 px-3 py-2 text-sm text-red-100">
            {error}
          </div>
        )}

        {friendLinkStatus === "failed" && (
          <div className="mt-4 rounded-md border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-100">
            {t("analysis.copyFriendLinkFailed")}
          </div>
        )}

        <div className="mt-5 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={isCreating}
            className="rounded-md border border-white/10 bg-white/5 px-4 py-3 text-sm font-semibold text-white/70 transition hover:bg-white/10 active:scale-[0.98] disabled:opacity-50"
          >
            {t("common.cancel")}
          </button>
          <button
            type="button"
            onClick={mode === "bot" ? onPlayBot : onCopyFriendLink}
            disabled={isCreating || !fen}
            className="rounded-md bg-[#4F39F6] px-4 py-3 text-sm font-semibold text-white transition active:scale-[0.98] disabled:opacity-50"
          >
            {isCreating
              ? t("common.creating")
              : mode === "bot"
                ? t("analysis.playWithBot")
                : friendLinkStatus === "copied"
                  ? t("analysis.friendLinkCopied")
                  : t("analysis.copyFriendLink")}
          </button>
        </div>
      </div>
    </div>
  );
}

type MoveGroup = {
  moveNumber: number;
  whiteMove?: AnalyzedMove;
  blackMove?: AnalyzedMove;
};

function groupMovesByNumber(moves: AnalyzedMove[]): MoveGroup[] {
  const groups = new Map<number, MoveGroup>();

  for (const move of moves) {
    const group = groups.get(move.moveNumber) ?? { moveNumber: move.moveNumber };

    if (move.color === "white") {
      group.whiteMove = move;
    } else {
      group.blackMove = move;
    }

    groups.set(move.moveNumber, group);
  }

  return Array.from(groups.values()).sort((a, b) => a.moveNumber - b.moveNumber);
}

function MovePairRow({
  moveNumber,
  whiteMove,
  blackMove,
  selectedPly,
  onSelectMove,
}: {
  moveNumber: number;
  whiteMove?: AnalyzedMove;
  blackMove?: AnalyzedMove;
  selectedPly: number | null;
  onSelectMove: (ply: number) => void;
}) {
  return (
    <div className="grid grid-cols-[34px_minmax(0,1fr)_minmax(0,1fr)] gap-2 rounded-md border border-white/10 bg-black/15 p-2">
      <div className="pt-2 text-right text-sm font-semibold text-white/40">{moveNumber}.</div>
      <MoveCell
        move={whiteMove}
        selected={selectedPly === whiteMove?.ply}
        onClick={() => whiteMove && onSelectMove(whiteMove.ply)}
      />
      <MoveCell
        move={blackMove}
        selected={selectedPly === blackMove?.ply}
        onClick={() => blackMove && onSelectMove(blackMove.ply)}
      />
    </div>
  );
}
