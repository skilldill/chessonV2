import { AppTopBar } from "../../components/AppTopBar/AppTopBar";
import { useState } from "react";
import { Link, useHistory } from "react-router-dom";
import { useTranslation } from "react-i18next";
import Knight from "../../assets/pieces/magicPieces/knight-black.png";
import Pawn from "../../assets/pieces/magicPieces/pawn-black.png";
import Queen from "../../assets/pieces/magicPieces/queen-black.png";
import { modes, nextPuzzle, readResults, type PuzzleMode } from "../../utils/puzzleTraining";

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

const MIN_RESULTS_FOR_ACCURACY = 10;

function accuracyPiece(accuracy: number | null) {
  if (accuracy === null) return Knight;
  if (accuracy < 50) return Pawn;
  if (accuracy < 80) return Knight;
  return Queen;
}

function Accuracy() {
  const { t } = useTranslation();
  const results = readResults();
  const remaining = MIN_RESULTS_FOR_ACCURACY - results.length;
  const accuracy = remaining > 0 ? null : Math.round(results.filter(Boolean).length * 100 / results.length);
  const piece = accuracyPiece(accuracy);

  return (
    <section className="relative isolate flex min-h-28 flex-col justify-center gap-1 overflow-hidden rounded-[1.25rem] bg-linear-to-br from-[#b1f8d2] via-[#70e4bd] to-[#46c4cf] py-4 pl-5 pr-[29%] text-[#082c29] sm:min-h-36 sm:gap-2 sm:pl-7">
      <div aria-hidden="true" className="absolute inset-y-0 right-0 -z-10 w-1/2 bg-[conic-gradient(#04534e1a_25%,transparent_0_50%,#04534e1a_0_75%,transparent_0)] bg-size-[56px_56px] mask-l-from-0% mask-l-to-100% sm:bg-size-[72px_72px]" />
      <img
        src={piece}
        alt=""
        className={`pointer-events-none absolute -z-10 object-contain object-bottom select-none ${
          piece === Pawn
            ? "-bottom-[4%] right-[1%] h-[94%] max-w-[33%]"
            : "-bottom-[14%] right-[4%] h-[109%] max-w-[26%]"
        }`}
      />
      {accuracy === null ? (
        <>
          <h2 className="text-sm font-medium sm:text-base">{t("puzzles.beforeAccuracy")}</h2>
          <p className="text-balance text-[22px] leading-tight font-bold tracking-tight sm:text-3xl">
            {t("puzzles.accuracyRemaining", { count: remaining })}
          </p>
        </>
      ) : (
        <>
          <h2 className="text-base font-semibold sm:text-lg">{t("puzzles.accuracy")}</h2>
          <strong className="text-5xl leading-none tracking-tight tabular-nums sm:text-6xl">
            {accuracy}%
          </strong>
        </>
      )}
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
    <main className="h-dvh overflow-y-auto bg-[#050507] text-white">
      <div className="relative h-14"><AppTopBar /></div>
      <div className="mx-auto max-w-[480px] px-4 py-3">
        <Link to="/main" className="inline-flex items-center gap-2 text-sm text-white/65 hover:text-white">
          <span aria-hidden="true">←</span> {t("puzzles.goHome")}
        </Link>
        <h1 className="mt-2 mb-3 text-[26px] font-bold tracking-tight sm:mt-5 sm:mb-8 sm:text-4xl">{t("puzzles.puzzles")}</h1>
        <div className="grid gap-4 sm:gap-6">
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

export default PuzzleListScreen;
