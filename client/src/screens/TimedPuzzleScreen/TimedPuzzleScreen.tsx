import { memo, useCallback, useEffect, useRef, useState, type ComponentProps } from "react";
import { Link, Redirect, useLocation, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ChessBoard } from "react-chessboard-ui";
import { getChessboardConfig } from "../../components/ChessBoardConfigs/ChessBoardConfigs";
import { ChessTimer } from "../../components/ChessTimer/ChessTimer";
import { API_PREFIX } from "../../constants/api";
import { useAppearance } from "../../hooks/useAppearance";
import { usePuzzle } from "../../hooks/usePuzzle";
import type { MoveData } from "../../types";
import type { PlayablePuzzle } from "../../types/puzzle";
import { levelFor, playerMoves, recordResult, timedDurations, timedIncrements, trackCompletion } from "../../utils/puzzleTraining";
import { isPuzzlePlayable } from "../../utils/puzzleValidation";
import { rememberRecentPuzzleId } from "../../utils/recentPuzzles";
import { Comparison, Invitation, ShareChallenge, type Challenge } from "./Challenge";
import "./timed.css";

type Batch = { runId: string; puzzles: PlayablePuzzle[] };
type Answer = { moves: number[][]; clean: boolean; elapsedMs: number };
type Score = { personal: boolean; best?: number; newRecord?: boolean; receipt?: string };
const preparationMs = 3000;
const feedbackMs = 500;

async function startRun(seconds: number, increment: number, signal: AbortSignal, challengeId?: string): Promise<Batch> {
  const response = await fetch(`${API_PREFIX}/puzzles/timed/start`, {
    method: "POST", credentials: "include", signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ seconds, increment, feedbackMs, challengeId }),
  });
  if (challengeId && response.status === 409) throw new Error("Challenge unavailable");
  const data = await response.json();
  if (!response.ok || !data.success || !data.runId || data.increment !== increment || data.feedbackMs !== feedbackMs) {
    throw new Error("Cannot start run");
  }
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
  const bonus = new URLSearchParams(useLocation().search).get("increment") ?? "0";
  const increment = timedIncrements.find(value => String(value) === bonus);
  if (!duration || increment === undefined) return <Redirect to="/puzzles" />;
  return <TimedSession key={`${seconds}-${increment}-${attempt}`} seconds={duration} increment={increment} retry={() => setAttempt(n => n + 1)} />;
}

export function ChallengeScreen() {
  const { challengeId } = useParams<{ challengeId: string }>();
  const [challenge, setChallenge] = useState<Challenge>();
  const [attempt, setAttempt] = useState(0);
  if (!challenge || challenge.id !== challengeId) {
    return <Invitation key={challengeId} id={challengeId} onStart={setChallenge} />;
  }
  return <TimedSession key={challengeId + "-" + attempt} seconds={challenge.seconds} increment={challenge.increment}
    challenge={challenge} retry={() => setAttempt(n => n + 1)} />;
}

function BackLink() {
  const { t } = useTranslation();
  return <Link replace to="/puzzles" className="inline-flex min-h-11 items-center gap-2 text-sm text-white/75 hover:text-white">
    <span aria-hidden="true">←</span> {t("puzzles.backToPuzzles")}
  </Link>;
}

type SessionProps = { challenge?: Challenge; seconds: number; increment: number; retry: () => void };

function TimedSession({ seconds, increment, challenge, retry }: SessionProps) {
  const { t } = useTranslation();
  const [batch, setBatch] = useState<Batch>();
  const [failed, setFailed] = useState<"challenge.unavailable" | "timed.loadError">();
  const { chessboardTheme } = useAppearance();

  useEffect(() => {
    const controller = new AbortController();
    startRun(seconds, increment, controller.signal, challenge?.id).then(result => {
      if (!controller.signal.aborted) setBatch(result);
    }).catch(error => {
      if (!controller.signal.aborted) setFailed(error.message === "Challenge unavailable" ? "challenge.unavailable" : "timed.loadError");
    });
    return () => controller.abort();
  }, [seconds, increment, challenge?.id]);

  return <main className="timed-screen">
    {batch ? <Round challenge={challenge} batch={batch} seconds={seconds} increment={increment} theme={chessboardTheme} retry={retry} /> :
      <div className="flex flex-col items-center gap-4 px-5 text-center">
        {failed ? <>
          <p role="alert">{t(failed)}</p>
          <button type="button" className="timed-primary" onClick={retry}>{t("puzzles.retry")}</button>
        </> : <>
          <div className="size-10 animate-spin rounded-full border-2 border-sky-300 border-t-transparent" />
          <p role="status">{t("timed.loading")}</p>
        </>}
        <BackLink />
      </div>}
  </main>;
}

function Round({ batch, seconds, increment, theme, challenge, retry }: SessionProps & { batch: Batch; theme: string }) {
  const { t } = useTranslation();
  const [startsAt] = useState(() => performance.now() + preparationMs);
  const [countdown, setCountdown] = useState(preparationMs / 1000);
  const [remaining, setRemaining] = useState(seconds);
  const [phase, setPhase] = useState<"playing" | "overtime" | "result">("playing");
  const [solved, setSolved] = useState(0);
  const [positionIndex, setPositionIndex] = useState(0);
  const endsAt = startsAt + seconds * 1000 + solved * (increment * 1000 + feedbackMs);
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
    // Save at the deadline, even if the player stays to finish the current puzzle.
    setPhase(answers.current.length === batch.puzzles.length ? "result" : "overtime");
    save();
  }, [batch.puzzles.length, save]);

  useEffect(() => {
    if (phase !== "playing") return;
    // Keep the solved board and freeze the clock until the feedback ends.
    if (positionIndex < solved) {
      const resumeAt = startsAt + answers.current[solved - 1].elapsedMs + feedbackMs;
      const timer = window.setTimeout(() => {
        if (solved === batch.puzzles.length) finish();
        else setPositionIndex(solved);
      }, Math.ceil(resumeAt - performance.now()));
      return () => window.clearTimeout(timer);
    }

    let timer: number;
    function tick() {
      window.clearTimeout(timer);
      if (finished.current || solved !== answers.current.length) return;
      const now = performance.now();
      const left = endsAt - now;
      if (left <= 0) return finish();
      const whole = Math.ceil(left / 1000);
      setCountdown(Math.max(0, Math.ceil((startsAt - now) / 1000)));
      if (now >= startsAt) setRemaining(whole);
      timer = window.setTimeout(tick, Math.ceil(left - (whole - 1) * 1000));
    }
    tick();
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [phase, startsAt, endsAt, solved, positionIndex, batch.puzzles.length, finish]);

  const onSolve = useCallback((id: string, history: MoveData[], clean: boolean) => {
    const now = performance.now();
    const results = answers.current;
    if (finished.current || now < startsAt || batch.puzzles[results.length]?.id !== id) return;
    if (now >= endsAt) return finish();
    results.push({ clean, moves: playerMoves(history), elapsedMs: Math.floor(now - startsAt) });
    setSolved(results.length);
    setRemaining(Math.ceil((endsAt - now) / 1000) + increment);
  }, [batch.puzzles, endsAt, increment, finish, startsAt]);

  const timeControl = t("profile.seconds", { count: seconds }) + (increment ? " + " + t("profile.seconds", { count: increment }) : "");

  if (phase === "result") return (
    <section className="winter-card timed-finish" data-tone="blue" aria-live="polite">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-1">
        <BackLink />
        <span className="inline-flex items-center gap-1.5 rounded-full bg-black/20 px-3 py-1.5 text-sm font-medium text-sky-100">
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v5l3 2" />
          </svg>
          {timeControl}
        </span>
      </div>
      {challenge ? <Comparison solved={solved} target={challenge.score} /> : <>
        <h1 className="text-2xl font-bold">{t(solved === batch.puzzles.length ? "timed.complete" : "timed.expired")}</h1>
        <strong className="mt-3 block text-8xl font-bold tabular-nums">{solved}</strong>
        <p className="mt-1 font-medium text-sky-100">{t("timed.solved")}</p>
      </>}
      {saveFailed ? <p role="alert" className="mt-3 text-sm text-rose-200">{t("timed.saveError")}{" "}
        <button className="cursor-pointer underline" onClick={save}>{t("puzzles.retry")}</button></p>
        : !score ? <p className="mt-3 text-sm">{t("common.saving")}</p>
        : score.personal && (score.newRecord
          ? <p className="mt-3 text-lg font-semibold text-emerald-300">{t("timed.record")}</p>
          : <p className="mt-3">{t("timed.best")} · {score.best}</p>)}
      <div className="mt-6 grid gap-3">
        {score?.receipt && <ShareChallenge receipt={score.receipt} reply={!!challenge} />}
        <button type="button" className={`timed-primary flex items-center justify-center gap-2 ${score?.receipt ? "timed-replay" : ""}`} onClick={retry}>
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 4v6h6M3 10a9 9 0 1 1 2 8" />
          </svg>
          {t("timed.again")}
        </button>
      </div>
      {score && !score.personal && <p className="mt-4 text-sm text-balance text-white/75">{t("timed.guest")}</p>}
    </section>
  );

  const position = batch.puzzles[positionIndex];
  const preparing = phase === "playing" && countdown > 0;
  return <>
    <div className="timed-game" inert={preparing}>
      <div className="timed-header">
        <div className="timed-summary">
          <BackLink />
          <p className="text-lg font-semibold tabular-nums">
            {t("profile.completed")} <span className="text-emerald-300">{solved}</span>
            {phase === "playing" && increment > 0 && solved > 0 && <span key={solved} className="timed-bonus ml-2 inline-block text-sm text-emerald-300">
              +{t("profile.seconds", { count: increment })}
            </span>}
          </p>
        </div>
        <div className="timed-clock scale-on-small-height">
          <ChessTimer active timeLineBottom
            seconds={phase === "overtime" ? 0 : remaining}
            initSeconds={Math.max(seconds, remaining)}
            expiredAction={{ label: t("timed.viewResult"), onClick: () => setPhase("result") }}
          />
        </div>
      </div>
      <div ref={board} className="timed-board">
        {size > 0 && <TimedBoard key={position.id} position={position} size={size} theme={theme}
          locked={preparing} expired={phase === "overtime"} onSolve={onSolve} />}
      </div>
      <div className="timed-footer">
        <span className="flex items-center gap-2">
          <span className={`size-3 rounded-full border border-white/60 ${position.sideToMove === "white" ? "bg-white" : "bg-black"}`} />
          {t("quick." + position.sideToMove)}
        </span>
        <span className="text-white/70">№ {positionIndex + 1} · {t("puzzles.mode." + position.difficulty)}</span>
      </div>
    </div>
    {preparing && <div className="timed-countdown" role="status">
      <div className="absolute left-5 top-3"><BackLink /></div>
      <p className="text-xl font-semibold text-sky-100">{t("timed.ready")}</p>
      <div className="timed-count" key={countdown}>{countdown}</div>
      <p className="text-white/70">{t("timed.title")} · {timeControl}</p>
    </div>}
  </>;
}

// ChessBoard reads squareSize on mount. On resize, resume the latest position
// without replaying the opponent's last move, which is already in that FEN.
function SizedChessBoard(props: ComponentProps<typeof ChessBoard>) {
  const [initial] = useState({ fen: props.FEN, change: props.change });
  return <ChessBoard {...props} FEN={initial.fen} change={props.change === initial.change ? undefined : props.change} />;
}

const TimedBoard = memo(function TimedBoard({ position, size, locked, expired, theme, onSolve }: {
  position: PlayablePuzzle; size: number; locked: boolean; expired: boolean; theme: string;
  onSolve: (id: string, history: MoveData[], clean: boolean) => void;
}) {
  const { t } = useTranslation();
  const { boardFen, boardResetVersion, movesHistory, playerColor, externalChangeMove, isLocked, submitMove, message } =
    usePuzzle(position.id, { timed: { position, onSolve: (moves, clean) => onSolve(position.id, moves, clean) } });

  const [expiryDismissed, setExpiryDismissed] = useState(false);
  useEffect(() => {
    if (!expired) return;
    const timer = window.setTimeout(() => setExpiryDismissed(true), 2000);
    return () => window.clearTimeout(timer);
  }, [expired]);

  const notice = message ?? (expired && !expiryDismissed ? "expired" : null);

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
    {notice && (
      <div role="status" className={`pointer-events-none absolute inset-x-0 top-0 z-10 py-1 text-center text-sm font-semibold ${
        notice === "solved" ? "bg-emerald-700/95" : "bg-rose-600/90"
      }`}>
        {t(notice === "expired" ? "timed.expired" : notice === "solved" ? "puzzles.correct" : "puzzles.incorrectMove")}
      </div>
    )}
  </>;
});
