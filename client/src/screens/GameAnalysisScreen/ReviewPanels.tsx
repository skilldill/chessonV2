import { useTranslation } from "react-i18next";
import type { UseGameAnalysisResult } from "../../hooks/useGameAnalysis";
import { formatScore } from "../../components/AnalysisEvaluationChart/AnalysisEvaluationChart";
import type { AnalyzedMove, GameAnalysisResult, MoveQuality } from "../../types/analysis";

const qualityClasses: Record<MoveQuality, string> = {
  excellent: "text-emerald-300", good: "text-sky-300", normal: "text-sky-200",
  bad: "text-amber-300", blunder: "text-rose-300",
};
const glyphs = { excellent: "", good: "", normal: "?!", bad: "?", blunder: "??" };

export function RefinementStatus({ status, progress, retry }: Pick<UseGameAnalysisResult, "status" | "progress" | "retry">) {
  const { t } = useTranslation();
  if (status === "failed") {
    return (
      <div role="alert" className="flex min-h-8 items-center justify-between gap-2 text-sm text-amber-200">
        <span>{t("analysis.refinementFailed")}</span>
        <button type="button" className="shrink-0 rounded-lg bg-white/10 px-3 py-2" onClick={retry}>{t("analysis.retry")}</button>
      </div>
    );
  }
  if (status === "done") {
    return (
      <div role="status" className="flex h-8 items-center gap-2 text-sm text-emerald-300">
        <span aria-hidden="true">✓</span> {t("analysis.complete")}
      </div>
    );
  }
  return (
    <div role="status" className="flex h-8 items-center gap-2 text-sm font-medium text-violet-200 tabular-nums">
      <span className="size-4 shrink-0 animate-spin rounded-full border-2 border-violet-400 border-t-transparent" aria-hidden="true" />
      {progress?.total ? t(progress.stage === "deep" ? "analysis.refining" : "analysis.updating", {
        current: progress.current, total: progress.total,
      }) : t("analysis.loading")}
    </div>
  );
}

function label(move: AnalyzedMove) {
  return `${move.moveNumber}${move.color === "white" ? "." : "..."} ${move.notation}`;
}

export function PositionDetails({ move, before, setBefore }: {
  move: AnalyzedMove | null; before: boolean; setBefore: (value: boolean) => void;
}) {
  const { t } = useTranslation();
  if (!move) return <p className="mb-3 flex min-h-[82px] items-center text-sm text-white/70">{t("analysis.startPosition")}</p>;
  const best = before ? move.bestMove : move.nextBestMove;
  const score = before ? formatScore(move.beforeScore, move.beforeMateIn) : formatScore(move.afterScore, move.afterMateIn);
  return (
    <div className="mb-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold sm:text-lg">{label(move)} <span className={qualityClasses[move.quality]}>{glyphs[move.quality]}</span></h2>
        <div className="flex rounded-xl border border-white/10 bg-black/20 p-1 text-sm font-medium">
          {[true, false].map(value => (
            <button type="button" key={String(value)} aria-pressed={before === value} onClick={() => setBefore(value)}
              className="min-h-9 cursor-pointer rounded-lg px-2 text-white/70 sm:px-3 aria-pressed:bg-[#5643cf] aria-pressed:text-white">
              {t(value ? "analysis.before" : "analysis.after")}
            </button>
          ))}
        </div>
      </div>
      <div className="flex min-h-7 flex-wrap items-center justify-between gap-1 text-sm max-[380px]:text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <strong className="rounded-md bg-white/10 px-2 py-1 tabular-nums">{score}</strong>
          {best?.notation && <span className="text-emerald-300" title={t("analysis.bestMoveArrowHint")}>↗ {t("analysis.bestMoveShort", { move: best.notation })}</span>}
        </div>
        {move.moveAccuracy != null && (
          <span className="text-white/70 tabular-nums">
            <span className="hidden min-[420px]:inline">{t("analysis.moveResult")}</span>
            <span className="min-[420px]:hidden">{t("analysis.accuracy")}</span> {Math.round(move.moveAccuracy)}%
          </span>
        )}
      </div>
    </div>
  );
}

function ChanceLoss({ move }: { move: AnalyzedMove }) {
  const { t } = useTranslation();
  if (move.winLoss == null) return <>{move.lossCp} cp</>;
  return <>{move.winLoss < 0.05 ? t("analysis.noLoss") : t("analysis.chanceLoss", { loss: move.winLoss.toFixed(1) })}</>;
}

export function KeyMomentCard({ move, onClick }: { move: AnalyzedMove; onClick: () => void }) {
  const { t } = useTranslation();
  return (
    <button type="button" onClick={onClick}
      className="w-full cursor-pointer rounded-2xl border border-rose-300/20 bg-linear-to-br from-rose-400/15 to-white/[0.03] p-4 text-left transition hover:border-rose-300/50">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold">{t("analysis.turningPoint")} · {label(move)}</span>
        <span className={qualityClasses[move.quality]}>{t(move.missedMate ? "analysis.missedMate" : "analysis.quality." + move.quality)} {glyphs[move.quality]}</span>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm tabular-nums">
        <span>{formatScore(move.beforeScore, move.beforeMateIn)} → {formatScore(move.afterScore, move.afterMateIn)}</span>
        <span className="text-white/75"><ChanceLoss move={move} /></span>
        {move.bestMove?.notation && <span className="text-emerald-300">{t("analysis.bestMoveShort", { move: move.bestMove.notation })} ↗</span>}
      </div>
    </button>
  );
}

export function Statistics({ counters }: { counters: GameAnalysisResult["counters"] }) {
  const { t } = useTranslation();
  const sides = ["white", "black"] as const;
  const rows = [
    ["averageLossCp", "averageLossCp", "text-white"],
    ["excellent", "excellentMoves", "text-emerald-300"],
    ["good", "goodMoves", "text-sky-300"],
    ["normal", "filter.normal", "text-sky-200"],
    ["bad", "filter.bad", "text-amber-300"],
    ["blunder", "blunders", "text-rose-300"],
    ["missedMates", "missedMates", "text-white"],
  ] as const;
  const phases = (["opening", "middlegame", "endgame"] as const)
    .filter(phase => sides.some(side => counters[side].phases?.[phase] != null));
  return (
    <section className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
      <table className="w-full text-right text-sm tabular-nums">
        <thead><tr>
          <th className="text-left font-medium text-white/70">{t("analysis.accuracy")}</th>
          {sides.map(side => <th key={side} className="w-1/4">{t("analysis." + side)}</th>)}
        </tr></thead>
        <tbody>
          <tr>
            <td />
            {sides.map(side => <td key={side} className="pb-2 text-xl font-bold sm:text-2xl">
              {counters[side].accuracy != null ? counters[side].accuracy + "%" : "—"}
            </td>)}
          </tr>
          {rows.map(([field, key, color]) => (
            <tr key={field} className="border-t border-white/[.07]">
              <th className={`py-1 text-left font-medium ${color}`}>
                {t("analysis." + (field === "excellent" && counters.white.bestMoves != null ? "bestMoves" : key))}
              </th>
              {sides.map(side => <td key={side}>{counters[side][field] ?? "—"}</td>)}
            </tr>
          ))}
        </tbody>
        {phases.length > 0 && <tbody>
          <tr><th colSpan={3} className="pt-4 pb-1 text-left text-xs font-medium tracking-wide text-white/60">{t("analysis.phaseAccuracy")}</th></tr>
          {phases.map(phase => (
            <tr key={phase} className="border-t border-white/[.07]">
              <th className="py-1 text-left font-medium">{t("analysis." + phase)}</th>
              {sides.map(side => {
                const value = counters[side].phases?.[phase];
                return <td key={side}>{value == null ? "—" : value + "%"}</td>;
              })}
            </tr>
          ))}
        </tbody>}
      </table>
    </section>
  );
}

export function MoveCell({ move, selected, onClick }: { move?: AnalyzedMove; selected: boolean; onClick: () => void }) {
  const { t } = useTranslation();
  if (!move) return <div />;
  const evaluation = formatScore(move.afterScore, move.afterMateIn);
  const description = move.missedMate ? t("analysis.missedMate")
    : move.isBest ? t("analysis.best") : t("analysis.quality." + move.quality);
  return (
    <button type="button" data-analysis-ply={move.ply} onClick={onClick} aria-pressed={selected}
      className="flex min-w-0 cursor-pointer flex-col gap-1 rounded-lg border border-transparent bg-white/[0.03] p-2 text-left text-xs hover:bg-white/10 aria-pressed:border-violet-400/70 aria-pressed:bg-violet-500/15">
      <span className="flex w-full flex-wrap items-baseline justify-between gap-x-1">
        <strong className="text-base">{move.notation}<span className={qualityClasses[move.quality]}>{glyphs[move.quality]}</span></strong>
        <span className="text-white/75 tabular-nums">{evaluation}</span>
      </span>
      <span className={qualityClasses[move.quality]}>{description}</span>
      {move.bestMove?.notation && !move.isBest && <span className="text-emerald-200/85">{t("analysis.bestMoveShort", { move: move.bestMove.notation })}</span>}
      {move.lossCp > 0 && <span className="text-white/60 tabular-nums">
        {move.beforeMateIn != null || move.afterMateIn != null
          ? <ChanceLoss move={move} /> : "−" + move.lossCp + " cp"}
      </span>}
    </button>
  );
}
