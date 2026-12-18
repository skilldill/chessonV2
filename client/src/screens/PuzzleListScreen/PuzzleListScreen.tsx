import { useState } from "react";
import { Link, useHistory } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { modes, nextPuzzle, readResults, RESULT_LIMIT, type PuzzleMode } from "../../utils/puzzleTraining";

const tones = { all: "purple", easy: "green", medium: "yellow", hard: "rose", progressive: "blue" };

function ModeIcon({ mode }: { mode: PuzzleMode }) {
  const paths = {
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

function Accuracy() {
  const { t } = useTranslation();
  const results = readResults();
  const clean = results.filter(Boolean).length;
  const percent = results.length ? Math.round(clean * 100 / results.length) : null;

  return (
    <section className="winter-card flex flex-col justify-between gap-3 p-4 sm:gap-5 sm:p-7" data-tone="green">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xl font-semibold">{t("puzzles.accuracy")}</h2>
        <span className="text-sm text-white/65">{t("puzzles.recent", { count: RESULT_LIMIT })}</span>
      </div>
      <div className="flex items-center justify-around gap-4 min-[800px]:flex-col min-[800px]:gap-7">
        <div className="relative grid w-[32%] max-w-40 shrink-0 place-items-center min-[800px]:w-52 min-[800px]:max-w-none">
          <svg className="w-full" viewBox="0 0 140 140" aria-hidden="true">
            {Array.from({ length: RESULT_LIMIT }, (_, i) => (
              <path key={i} d="M70 5v10" transform={`rotate(${i * 360 / RESULT_LIMIT} 70 70)`}
                strokeWidth="6" strokeLinecap="round"
                stroke={results[i] === undefined ? "#ffffff26" : results[i] ? "#74e6bd" : "#fc8fa3"} />
            ))}
          </svg>
          <strong className="absolute text-3xl tracking-tight sm:text-4xl min-[800px]:text-5xl">
            {percent ?? "—"}{percent !== null && <span className="ml-0.5 text-[0.62em] text-white/65">%</span>}
          </strong>
        </div>
        <dl className="grid w-full max-w-58 gap-2 text-sm sm:text-base min-[800px]:max-w-none">
          {[
            [t("puzzles.clean"), clean, "bg-[#74e6bd]"],
            [t("puzzles.assisted"), results.length - clean, "bg-[#fc8fa3]"],
          ].map(([label, count, color]) => (
            <div key={label} className="flex items-center justify-between gap-2">
              <dt className="flex items-center gap-2 text-white/85">
                <span className={`size-2 shrink-0 rounded-full ${color}`} />{label}
              </dt>
              <dd className="font-semibold tabular-nums">{count}</dd>
            </div>
          ))}
        </dl>
      </div>
      <p className="border-t border-white/10 pt-3 text-[13px] leading-5 sm:pt-4 sm:text-sm text-white/65">{t("puzzles.accuracyInfo")}</p>
    </section>
  );
}

export function PuzzleListScreen() {
  const { t } = useTranslation();
  const history = useHistory();
  const [pending, setPending] = useState<PuzzleMode | null>(null);
  const [error, setError] = useState("");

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
      <div className="mx-auto max-w-[1024px] px-4 py-3 sm:px-7 sm:py-9">
        <Link to="/main" className="inline-flex items-center gap-2 text-sm text-white/65 hover:text-white">
          <span aria-hidden="true">←</span> {t("puzzles.goHome")}
        </Link>
        <h1 className="mt-2 mb-3 text-[26px] font-bold tracking-tight sm:mt-5 sm:mb-8 sm:text-4xl">{t("puzzles.puzzles")}</h1>
        <div className="grid gap-4 sm:gap-6 min-[800px]:grid-cols-[2fr_3fr] min-[800px]:gap-9">
          <Accuracy />
          <section aria-busy={pending !== null}>
            <h2 className="mb-3 text-xl font-semibold sm:mb-4">{t("puzzles.chooseMode")}</h2>
            <div className="grid gap-2 sm:gap-3">
              {modes.map(mode => (
                <button type="button" key={mode} data-tone={tones[mode]} disabled={pending !== null}
                  onClick={() => void start(mode)}
                  className="winter-card group flex min-h-14 cursor-pointer items-center gap-3 px-4 py-2 sm:gap-4 sm:py-3 text-left transition active:scale-[0.99] disabled:cursor-wait sm:min-h-20 sm:px-5">
                  <span className="winter-card-icon grid size-10 shrink-0 place-items-center rounded-xl border sm:size-12">
                    <ModeIcon mode={mode} />
                  </span>
                  <span className="grow">
                    <span className="block text-base font-semibold sm:text-lg">{t(`puzzles.mode.${mode}`)}</span>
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
    </main>
  );
}
