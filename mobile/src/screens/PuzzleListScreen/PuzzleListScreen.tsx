import { AppTopBar } from "../../components/AppTopBar/AppTopBar";
import { useEffect, useRef, useState } from "react";
import { Link, useHistory } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { PuzzleAccuracy } from "../../components/PuzzleAccuracy";
import {
  modes, timedDurations, timedIncrements, nextPuzzle, loadResults,
  readTimedSettings, saveTimedSettings, type PuzzleMode,
} from "../../utils/puzzleTraining";

const tones = { timed: "blue", all: "purple", easy: "green", medium: "yellow", hard: "rose", progressive: "blue" };

function ModeIcon({ mode }: { mode: PuzzleMode | "timed" }) {
  const paths = {
    timed: "M20 14a8 8 0 1 1-16 0 8 8 0 0 1 16 0M10 2h4m-2 0v4m6 2 2-2m-8 8 3-4",
    all: "M3 6h2c5 0 8 12 13 12h3m-3-3 3 3-3 3M3 18h2c2 0 3-1 4.5-3.1m5-6C16 6.8 17 6 19 6h2m-3-3 3 3-3 3",
    easy: "M9 10a4 4 0 1 1 6 0M8 10h8v3H8zM9 13c0 3-1 4-3 5v3h12v-3c-2-1-3-2-3-5M6 18h12",
    medium: "M5 3h3v3h2.5V3h3v3H16V3h3v6l-3 2H8L5 9zM8 11l-1 6-2 1v3h14v-3l-2-1-1-6M7 17h10",
    hard: "M5 16 3 7l5 4 4-7 4 7 5-4-2 9H5Zm1 4h12M3 6v.1M12 3v.1M21 6v.1",
    progressive: "M3 20h6v-5h6v-5h6M3 12l9-9M5 3h7v7",
  };
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.7" className="size-6" aria-hidden="true">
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
  const [seconds, setSeconds] = useState<number>(timedDurations[0]);
  const [increment, setIncrement] = useState<number>(0);
  const [pending, setPending] = useState<PuzzleMode | null>(null);
  const [error, setError] = useState("");

  const [results, setResults] = useState<boolean[] | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void loadResults(controller.signal).then(data => {
      if (!controller.signal.aborted) setResults(data);
    });
    return () => controller.abort();
  }, []);

  function openTimeDialog() {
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
    <main className="h-dvh overflow-y-auto bg-[#050507] text-white">
      <div className="relative h-14"><AppTopBar /></div>
      <div className="mx-auto max-w-[480px] px-4 py-3">
        <Link to="/main" className="inline-flex items-center gap-2 text-sm text-white/65 hover:text-white">
          <span aria-hidden="true">←</span> {t("puzzles.goHome")}
        </Link>
        <h1 className="mt-2 mb-3 text-[26px] font-bold tracking-tight sm:mt-5 sm:mb-8 sm:text-4xl">{t("puzzles.puzzles")}</h1>
        <div className="grid gap-4 sm:gap-6">
          {results ? <PuzzleAccuracy results={results} /> : (
            <div className="winter-card min-h-28 animate-pulse sm:min-h-36" data-tone="green" aria-busy />
          )}
          <section aria-busy={pending !== null}>
            <h2 className="mb-3 text-xl font-semibold sm:mb-4">{t("puzzles.chooseMode")}</h2>
            <div className="grid gap-2 sm:gap-3">
              {(["timed", ...modes] as const).map(mode => (
                <button type="button" key={mode} data-tone={tones[mode]} disabled={pending !== null}
                  aria-haspopup={mode === "timed" ? "dialog" : undefined}
                  onClick={() => mode === "timed" ? openTimeDialog() : void start(mode)}
                  className="winter-card group flex min-h-14 cursor-pointer items-center gap-3 px-4 py-2 sm:gap-4 sm:py-3 text-left transition active:scale-[0.99] disabled:cursor-wait sm:min-h-20 sm:px-5">
                  <span className="winter-card-icon grid size-10 shrink-0 place-items-center rounded-xl border sm:size-12">
                    <ModeIcon mode={mode} />
                  </span>
                  <span className="grow">
                    <span className="block text-base font-semibold sm:text-lg">{t(mode === "timed" ? "timed.title" : `puzzles.mode.${mode}`)}</span>
                    {mode === "progressive" && <span className="block text-[13px] text-white/75 sm:text-sm">{t("puzzles.progression")}</span>}
                  </span>
                  {pending === mode ? (
                    <span className="size-5 shrink-0 animate-spin rounded-full border-2 border-white/30 border-t-white" role="status" aria-label={t("puzzles.pickingTitle")} />
                  ) : (
                    <svg className="size-5 shrink-0 text-white/65 transition group-hover:translate-x-1 group-hover:text-white" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M4 12h16m-7-7 7 7-7 7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  )}
                </button>
              ))}
            </div>
            {error && <p role="alert" className="mt-3 text-sm text-rose-300">{error}</p>}
          </section>
        </div>
      </div>
      <dialog ref={timeDialog} aria-labelledby="timed-title"
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-3xl border border-white/15 bg-[#121217] text-white shadow-2xl backdrop:bg-black/50 backdrop:backdrop-blur-sm"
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
    </main>
  );
}

export default PuzzleListScreen;
