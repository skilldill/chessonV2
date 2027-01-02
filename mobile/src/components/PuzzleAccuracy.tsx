import { useTranslation } from "react-i18next";
import Knight from "../assets/pieces/magicPieces/knight-black.webp";
import Pawn from "../assets/pieces/magicPieces/pawn-black.webp";
import Queen from "../assets/pieces/magicPieces/queen-black.webp";

const MIN_RESULTS_FOR_ACCURACY = 10;

function accuracyPiece(accuracy: number | null) {
  if (accuracy === null) return Knight;
  if (accuracy < 50) return Pawn;
  if (accuracy < 80) return Knight;
  return Queen;
}

export function PuzzleAccuracy({ results, compact = false }: { results: boolean[]; compact?: boolean }) {
  const { t } = useTranslation();
  const remaining = MIN_RESULTS_FOR_ACCURACY - results.length;
  const accuracy = remaining > 0 ? null : Math.round(results.filter(Boolean).length * 100 / results.length);
  const piece = accuracyPiece(accuracy);

  return (
    <section className="puzzle-accuracy relative isolate flex min-h-28 flex-col justify-center gap-1 overflow-hidden rounded-[1.25rem] bg-linear-to-br from-[#b1f8d2] via-[#70e4bd] to-[#46c4cf] py-4 pl-5 pr-[29%] text-[#082c29] sm:min-h-36 sm:gap-2 sm:pl-7">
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
          <h2 className="text-sm font-medium sm:text-base">{t(compact ? "puzzles.accuracy" : "puzzles.beforeAccuracy")}</h2>
          <p className="text-balance text-[22px] leading-tight font-bold tracking-tight sm:text-3xl">
            {t(compact ? "puzzles.compactRemaining" : "puzzles.accuracyRemaining", { count: remaining })}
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
