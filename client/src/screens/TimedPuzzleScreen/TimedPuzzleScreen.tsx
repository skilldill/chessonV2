import { memo, useCallback, useEffect, useRef, useState, type ComponentProps } from "react";
import { Link, Redirect, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ChessBoard } from "react-chessboard-ui";
import { getChessboardConfig } from "../../components/ChessBoardConfigs/ChessBoardConfigs";
import { ChessTimer } from "../../components/ChessTimer/ChessTimer";
import { API_PREFIX } from "../../constants/api";
import { useAppearance } from "../../hooks/useAppearance";
import { usePuzzle } from "../../hooks/usePuzzle";
import type { MoveData } from "../../types";
import type { PlayablePuzzle } from "../../types/puzzle";
import { levelFor, playerMoves, recordResult, timedDurations, trackCompletion } from "../../utils/puzzleTraining";
import { isPuzzlePlayable } from "../../utils/puzzleValidation";
import { rememberRecentPuzzleId } from "../../utils/recentPuzzles";
import "./timed.css";

type Batch = { runId: string; puzzles: PlayablePuzzle[] };
type Answer = { moves: number[][]; clean: boolean; elapsedMs: number };
type Score = { personal: boolean; best?: number; newRecord?: boolean };
const preparationMs = 3000;

async function startRun(seconds: number, signal: AbortSignal): Promise<Batch> {
  const response = await fetch(`${API_PREFIX}/puzzles/timed/start`, {
    method: "POST", credentials: "include", signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ seconds }),
  });
  const data = await response.json();
  if (!response.ok || !data.success || !data.runId) throw new Error("Cannot start run");
  const puzzles: PlayablePuzzle[] = data.puzzles;
  if (puzzles.length !== 100 || new Set(puzzles.map(p => p.id)).size !== 100 ||
      puzzles.some((p, index) => p.difficulty !== levelFor("progressive", index) || !isPuzzlePlayable(p))) {
    throw new Error("Invalid puzzle batch");
  }
  return { runId: data.runId, puzzles };
}

async function saveScore(runId: string, answers: Answer[]): Promise<Score> {
  const response = await fetch(`${API_PREFIX}/puzzles/timed/finish`, {
    method: "POST", credentials: "include", keepalive: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ runId, answers }),
  });
  const data = await response.json();
  if (!response.ok || !data.success || data.solved !== answers.length) throw new Error("Cannot save score");
  if (!data.personal) answers.forEach(answer => recordResult(answer.clean));
  return data;
}

export function TimedPuzzleScreen() {
  const { seconds } = useParams<{ seconds: string }>();
  const [attempt, setAttempt] = useState(0);
  const duration = timedDurations.find(value => String(value) === seconds);
  if (!duration) return <Redirect to="/puzzles" />;
  return <TimedSession key={seconds + "-" + attempt} seconds={duration} retry={() => setAttempt(n => n + 1)} />;
}

function BackLink() {
  const { t } = useTranslation();
  return <Link replace to="/puzzles" className="inline-flex min-h-11 items-center gap-2 text-sm text-white/75 hover:text-white">
    <span aria-hidden="true">←</span> {t("puzzles.backToPuzzles")}
  </Link>;
}

function TimedSession({ seconds, retry }: { seconds: number; retry: () => void }) {
  const { t } = useTranslation();
  const [batch, setBatch] = useState<Batch>();
  const [failed, setFailed] = useState(false);
  const { chessboardTheme } = useAppearance();

  useEffect(() => {
    const controller = new AbortController();
    startRun(seconds, controller.signal).then(result => {
      if (!controller.signal.aborted) setBatch(result);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [seconds]);

  return <main className="timed-screen">
    {batch ? <Round batch={batch} seconds={seconds} theme={chessboardTheme} retry={retry} /> :
      <div className="flex flex-col items-center gap-4 px-5 text-center">
        {failed ? <>
          <p role="alert">{t("timed.loadError")}</p>
          <button type="button" className="timed-primary" onClick={retry}>{t("puzzles.retry")}</button>
        </> : <>
          <div className="size-10 animate-spin rounded-full border-2 border-sky-300 border-t-transparent" />
          <p role="status">{t("timed.loading")}</p>
        </>}
        <BackLink />
      </div>}
  </main>;
}

function Round({ batch, seconds, theme, retry }: { batch: Batch; seconds: number; theme: string; retry: () => void }) {
  const { t } = useTranslation();
  const [startsAt] = useState(() => performance.now() + preparationMs);
  const endsAt = startsAt + seconds * 1000;
  const [remaining, setRemaining] = useState(seconds + 3);
  const [solved, setSolved] = useState(0);
  const [score, setScore] = useState<Score>();
  const [saveFailed, setSaveFailed] = useState(false);
  const answers = useRef<Answer[]>([]);
  const finished = useRef(false);
  const board = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(0);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setSize(entry.contentRect.width));
    observer.observe(board.current!);
    return () => observer.disconnect();
  }, []);


  const save = useCallback(() => {
    setSaveFailed(false);
    trackCompletion(saveScore(batch.runId, answers.current).then(setScore).catch(() => setSaveFailed(true)));
  }, [batch.runId]);

  const finish = useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    setRemaining(0);
    save();
  }, [save]);

  useEffect(() => {
    let timer: number;
    function tick() {
      window.clearTimeout(timer);
      if (finished.current) return;
      const left = endsAt - performance.now();
      if (left <= 0) return finish();
      const whole = Math.ceil(left / 1000);
      setRemaining(whole);
      timer = window.setTimeout(tick, Math.ceil(left - (whole - 1) * 1000));
    }
    tick();
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [endsAt, finish]);

  const onSolve = useCallback((id: string, history: MoveData[], clean: boolean) => {
    const now = performance.now();
    const results = answers.current;
    if (finished.current || now < startsAt || batch.puzzles[results.length]?.id !== id) return;
    if (now >= endsAt) return finish();
    results.push({ clean, moves: playerMoves(history), elapsedMs: Math.floor(now - startsAt) });
    setSolved(results.length);
    if (results.length === batch.puzzles.length) finish();
  }, [batch.puzzles, endsAt, finish, startsAt]);

  if (!remaining) return (
    <section className="winter-card timed-result" data-tone="blue" aria-live="polite">
      <h1 className="text-xl font-semibold">{t(solved === batch.puzzles.length ? "timed.complete" : "timed.expired")}</h1>
      <p className="mt-6 text-sky-100">{t("timed.solved", { count: seconds })}</p>
      <strong className="my-1 block text-8xl font-bold tabular-nums">{solved}</strong>
      <div className="my-5 min-h-7 text-sm">
        {saveFailed ? <p role="alert" className="text-rose-200">{t("timed.saveError")}{" "}
          <button className="cursor-pointer underline" onClick={save}>{t("puzzles.retry")}</button></p>
          : !score ? t("common.saving")
          : !score.personal ? t("timed.guest")
          : score.newRecord ? <p className="text-lg font-semibold text-emerald-300">{t("timed.record")}</p>
          : <p>{t("timed.best")} · {score.best}</p>}
      </div>
      <button type="button" className="timed-primary mb-2 w-full" onClick={retry}>{t("timed.again")}</button>
      <BackLink />
    </section>
  );

  const position = batch.puzzles[solved];
  const preparing = remaining > seconds;
  return <>
    <div className="timed-game" inert={preparing}>
      <div className="timed-header">
        <div className="timed-summary">
          <BackLink />
          <p className="text-lg font-semibold tabular-nums">{t("profile.completed")} <span className="text-emerald-300">{solved}</span></p>
        </div>
        <div className="timed-clock scale-on-small-height">
          <ChessTimer active timeLineBottom seconds={Math.min(seconds, remaining)} initSeconds={seconds} />
        </div>
      </div>
      <div ref={board} className="timed-board">
        {size > 0 && <TimedBoard key={position.id} position={position} size={size} theme={theme} locked={preparing} onSolve={onSolve} />}
      </div>
      <div className="timed-footer">
        <span className="flex items-center gap-2">
          <span className={`size-3 rounded-full border border-white/60 ${position.sideToMove === "white" ? "bg-white" : "bg-black"}`} />
          {t("quick." + position.sideToMove)}
        </span>
        <span className="text-white/70">№ {solved + 1} · {t("puzzles.mode." + position.difficulty)}</span>
      </div>
    </div>
    {preparing && <div className="timed-countdown" role="status">
      <div className="absolute left-5 top-3"><BackLink /></div>
      <p className="text-xl font-semibold text-sky-100">{t("timed.ready")}</p>
      <div className="timed-count" key={remaining}>{remaining - seconds}</div>
      <p className="text-white/70">{t("timed.title")} · {t("profile.seconds", { count: seconds })}</p>
    </div>}
  </>;
}

// ChessBoard reads squareSize on mount. On resize, resume the latest position
// without replaying the opponent's last move, which is already in that FEN.
function SizedChessBoard(props: ComponentProps<typeof ChessBoard>) {
  const [initial] = useState({ fen: props.FEN, change: props.change });
  return <ChessBoard {...props} FEN={initial.fen} change={props.change === initial.change ? undefined : props.change} />;
}

const TimedBoard = memo(function TimedBoard({ position, size, locked, theme, onSolve }: {
  position: PlayablePuzzle; size: number; locked: boolean; theme: string;
  onSolve: (id: string, history: MoveData[], clean: boolean) => void;
}) {
  const { t } = useTranslation();
  const { boardFen, boardResetVersion, movesHistory, playerColor, externalChangeMove, isLocked, submitMove, message } =
    usePuzzle(position.id, { timed: { position, onSolve: (moves, clean) => onSolve(position.id, moves, clean) } });

  useEffect(() => {
    if (!locked) rememberRecentPuzzleId(position.id);
  }, [locked, position.id]);

  return <>
    <SizedChessBoard
      key={`${boardResetVersion}-${size}`}
      FEN={movesHistory.at(-1)?.FEN ?? boardFen}
      playerColor={playerColor}
      reversed={playerColor === "black"}
      viewOnly={locked || isLocked}
      onChange={move => submitMove(move as MoveData)}
      onEndGame={() => undefined}
      change={externalChangeMove}
      config={{ squareSize: size / 8, ...getChessboardConfig(theme) }}
    />
    {message === "incorrect" && <div role="status" className="pointer-events-none absolute inset-x-0 top-0 z-10 bg-rose-600/90 py-1 text-center text-sm font-semibold">
      {t("puzzles.incorrectMove")}
    </div>}
  </>;
});
