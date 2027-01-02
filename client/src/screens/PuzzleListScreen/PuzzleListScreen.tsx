import { useEffect, useRef, useState } from "react";
import { Link, useHistory } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { HomePrimaryCard } from "../../components/HomeCards/HomeCards";
import { PuzzleOverview } from "./PuzzleOverview";
import {
  timedDurations, timedIncrements, nextPuzzle, loadResults, type PuzzleResults,
  readTimedSettings, saveTimedSettings, type PuzzleMode,
} from "../../utils/puzzleTraining";
import "./PuzzleListScreen.css";

const levels = [
  { mode: "easy", tone: "green" },
  { mode: "medium", tone: "yellow" },
  { mode: "hard", tone: "rose" },
] as const;

const dialogClass = "m-auto w-[calc(100%-2rem)] max-w-md rounded-3xl border border-white/15 bg-[#121217] text-white shadow-2xl backdrop:bg-black/50 backdrop:backdrop-blur-sm";

function ModeIcon({ mode }: { mode: PuzzleMode | "timed" | "difficulty" }) {
  const paths = {
    difficulty: "M4 20v-6h3v6zM10.5 20V9h3v11zM17 20V4h3v16z",
    timed: "M20 14a8 8 0 1 1-16 0 8 8 0 0 1 16 0M10 2h4m-2 0v4m6 2 2-2m-8 8 3-4",
    all: "M3 6h2c5 0 8 12 13 12h3m-3-3 3 3-3 3M3 18h2c2 0 3-1 4.5-3.1m5-6C16 6.8 17 6 19 6h2m-3-3 3 3-3 3",
    easy: "M9 10a4 4 0 1 1 6 0M8 10h8v3H8zM9 13c0 3-1 4-3 5v3h12v-3c-2-1-3-2-3-5M6 18h12",
    medium: "M5 3h3v3h2.5V3h3v3H16V3h3v6l-3 2H8L5 9zM8 11l-1 6-2 1v3h14v-3l-2-1-1-6M7 17h10",
    hard: "M5 16 3 7l5 4 4-7 4 7 5-4-2 9H5Zm1 4h12M3 6v.1M12 3v.1M21 6v.1",
    progressive: "M3 20h6v-5h6v-5h6M3 12l9-9M5 3h7v7",
  };
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.7" className="size-8" aria-hidden="true">
      <path d={paths[mode]} />
    </svg>
  );
}

function TimeOptions({ label, values, selected, onSelect, bonus }: {
  label: string; values: readonly number[]; selected: number; onSelect: (value: number) => void; bonus?: boolean;
}) {
  const { t } = useTranslation();
  return <fieldset>
    <legend className="mb-2 text-sm text-white/80">{label}</legend>
    <div className="grid grid-cols-3 gap-2">
      {values.map(value => (
        <button key={value} type="button" aria-pressed={selected === value} onClick={() => onSelect(value)}
          className="h-11 cursor-pointer rounded-xl border border-white/15 bg-white/5 font-semibold tabular-nums transition hover:border-white/35 aria-pressed:border-indigo-400 aria-pressed:bg-indigo-500/30">
          {bonus && value > 0 ? "+" : ""}{t("profile.seconds", { count: value })}
        </button>
      ))}
    </div>
  </fieldset>;
}

export function PuzzleListScreen() {
  const { t } = useTranslation();
  const history = useHistory();
  const timeDialog = useRef<HTMLDialogElement>(null);
  const difficultyDialog = useRef<HTMLDialogElement>(null);
  const [seconds, setSeconds] = useState<number>(timedDurations[0]);
  const [increment, setIncrement] = useState<number>(0);
  const [pending, setPending] = useState<PuzzleMode | null>(null);
  const [error, setError] = useState("");

  const [summary, setSummary] = useState<PuzzleResults>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void loadResults(controller.signal).then(data => {
      if (!controller.signal.aborted) setSummary(data);
    });
    return () => controller.abort();
  }, [attempt]);

  function openTimeDialog() {
    setError("");
    const saved = readTimedSettings();
    setSeconds(saved.seconds);
    setIncrement(saved.increment);
    timeDialog.current?.showModal();
  }

  async function start(mode: PuzzleMode) {
    const origin = history.location;
    setPending(mode);
    setError("");
    try {
      const target = await nextPuzzle({ mode, solved: 0, remaining: [] });
      if (history.location !== origin) return;
      if (target) history.push(target);
      else setError(t("puzzles.emptyLevel"));
    } catch {
      setError(t("puzzles.pickError"));
    } finally {
      setPending(null);
    }
  }

  return (
    <main className="min-h-[calc(100dvh-77px)] bg-[#050507] text-white">
      <div className="mx-auto max-w-[1120px] px-4 py-5 sm:px-6">
        <div className="-ml-2 mb-3 flex items-center gap-1 text-[26px] sm:mb-5 sm:text-4xl">
          <Link to="/main" aria-label={t("puzzles.goHome")} title={t("puzzles.goHome")}
            className="grid size-11 shrink-0 place-items-center rounded-xl transition-colors hover:bg-white/10 focus-visible:outline-2">
            <svg aria-hidden="true" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M16 4 8 12l8 8" />
            </svg>
          </Link>
          <h1 className="font-bold tracking-tight">{t("puzzles.puzzles")}</h1>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:gap-5">
          <PuzzleOverview summary={summary} retry={() => {
            setSummary(undefined);
            setAttempt(value => value + 1);
          }} />
          <section aria-labelledby="modes-title" aria-busy={pending !== null}>
            <h2 id="modes-title" className="sr-only">{t("puzzles.chooseMode")}</h2>
            <div className="grid gap-5 min-[900px]:grid-cols-2">
              <HomePrimaryCard
                title={t("timed.title")}
                subtitle={t("puzzles.timedDescription")}
                tone="blue"
                icon={<ModeIcon mode="timed" />}
                badges={[timedDurations.map(value => t("profile.seconds", { count: value })).join(" · ")]}
                actionLabel={t("puzzles.setTime")}
                hasPopup="dialog"
                disabled={pending !== null}
                onClick={openTimeDialog}
              />
              <HomePrimaryCard
                title={t("puzzles.mode.all")}
                subtitle={t("puzzles.allDescription")}
                tone="purple"
                icon={<ModeIcon mode="all" />}
                badges={[t("puzzles.hints")]}
                actionLabel={t("puzzles.startTraining")}
                disabled={pending !== null}
                onClick={() => void start("all")}
              />
              <HomePrimaryCard
                title={t("puzzles.mode.progressive")}
                subtitle={t("puzzles.progression")}
                tone="green"
                icon={<ModeIcon mode="progressive" />}
                badges={[t("puzzles.noTimer")]}
                actionLabel={t("puzzles.startEasy")}
                disabled={pending !== null}
                onClick={() => void start("progressive")}
              />
              <HomePrimaryCard
                title={t("puzzles.mode.difficulty")}
                subtitle={t("puzzles.difficultyDescription")}
                tone="yellow"
                icon={<ModeIcon mode="difficulty" />}
                badges={[t("puzzles.levels")]}
                actionLabel={t("puzzles.selectDifficulty")}
                hasPopup="dialog"
                disabled={pending !== null}
                onClick={() => { setError(""); difficultyDialog.current?.showModal(); }}
              />
            </div>
            {pending && (
              <div role="status" className="fixed bottom-6 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-xl border border-white/15 bg-[#121217] px-4 py-3 shadow-xl">
                <span className="size-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                {t("puzzles.pickingTitle")}
              </div>
            )}
            {error && <p role="alert" className="mt-3 text-sm text-rose-300">{error}</p>}
          </section>
        </div>
      </div>
      <dialog ref={timeDialog} aria-labelledby="timed-title"
        className={dialogClass}
        onClick={event => { if (event.target === event.currentTarget) timeDialog.current?.close(); }}>
        <form className="space-y-5 p-5 sm:p-6" onSubmit={event => {
          event.preventDefault();
          saveTimedSettings(seconds, increment);
          timeDialog.current?.close();
          history.push(`/puzzles/timed/${seconds}?increment=${increment}`);
        }}>
          <h2 id="timed-title" className="text-center text-xl font-semibold">{t("timed.title")}</h2>
          <TimeOptions label={t("timed.base")} values={timedDurations} selected={seconds} onSelect={setSeconds} />
          <TimeOptions label={t("timed.increment")} values={timedIncrements} selected={increment} onSelect={setIncrement} bonus />
          <div className="grid grid-cols-2 gap-3 font-semibold">
            <button type="button" className="min-h-12 cursor-pointer rounded-xl border border-white/15 bg-white/10 hover:bg-white/15"
              onClick={() => timeDialog.current?.close()}>{t("common.cancel")}</button>
            <button type="submit" className="min-h-12 cursor-pointer rounded-xl bg-[#4F39F6] hover:bg-[#604df1]">{t("timed.start")}</button>
          </div>
        </form>
      </dialog>
      <dialog ref={difficultyDialog} aria-labelledby="difficulty-title" className={dialogClass}
        onClick={event => { if (event.target === event.currentTarget) difficultyDialog.current?.close(); }}>
        <div className="space-y-4 p-5 sm:p-6">
          <h2 id="difficulty-title" className="text-center text-xl font-semibold">{t("puzzles.selectDifficulty")}</h2>
          <div className="grid gap-3">
            {levels.map(({ mode, tone }) => (
              <button type="button" key={mode} data-tone={tone} disabled={pending !== null}
                onClick={() => { difficultyDialog.current?.close(); void start(mode); }}
                className="winter-card group flex min-h-16 cursor-pointer items-center gap-3 px-4 py-3 text-left font-semibold motion-safe:transition active:scale-[0.99]">
                <span className="winter-card-icon grid size-11 shrink-0 place-items-center rounded-full">
                  <ModeIcon mode={mode} />
                </span>
                {t(`puzzles.mode.${mode}`)}
                <svg className="ml-auto size-5 text-white/75 motion-safe:transition group-hover:translate-x-1" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M4 12h16m-7-7 7 7-7 7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            ))}
          </div>
          <button type="button" className="min-h-12 w-full cursor-pointer rounded-xl border border-white/15 bg-white/10 font-semibold hover:bg-white/15"
            onClick={() => difficultyDialog.current?.close()}>{t("common.cancel")}</button>
        </div>
      </dialog>
    </main>
  );
}
