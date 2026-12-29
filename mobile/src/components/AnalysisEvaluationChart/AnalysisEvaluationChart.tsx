import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { AnalysisEvaluationPoint, MoveQuality } from "../../types/analysis";

const colors: Partial<Record<MoveQuality, string>> = {
  normal: "#7dd3fc",
  bad: "#fbbf24",
  blunder: "#fb7185",
};

export function formatScore(score: number, mate?: number) {
  if (mate === 0) return "#";
  if (mate !== undefined) return (mate < 0 ? "−M" : "M") + Math.abs(mate);
  return (score > 0 ? "+" : "") + score.toFixed(2);
}

function height(point: AnalysisEvaluationPoint) {
  if (point.mateIn !== undefined) return point.score > 0 ? 100 : 0;
  return point.winPercent ?? 100 / (1 + Math.exp(-0.368208 * point.score));
}

export function AnalysisEvaluationChart({ points, selectedPly, onPointClick }: {
  points: AnalysisEvaluationPoint[];
  selectedPly?: number | null;
  onPointClick: (point: AnalysisEvaluationPoint) => void;
}) {
  const { t, i18n } = useTranslation();
  const [hover, setHover] = useState<number>();
  const current = points[selectedPly ?? 0] ?? points[0];
  if (!current) return null;
  const point = hover !== undefined ? points[hover] ?? current : current;
  const last = Math.max(1, points.length - 1);
  const x = (p: AnalysisEvaluationPoint) => 100 * p.ply / last;
  const y = (p: AnalysisEvaluationPoint) => 95 - 0.9 * height(p);
  const line = points.map(p => x(p) + "," + y(p)).join(" ");
  const phases = points.filter((p, i) => p.phase && p.phase !== points[i - 1]?.phase);
  const score = (p: AnalysisEvaluationPoint) => formatScore(p.score, p.mateIn);
  return (
    <section className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">{t("analysis.chart.title")}</h2>
        <span className="flex items-center gap-2 text-sm tabular-nums">
          {point.ply ? t("analysis.ply", { ply: point.ply }) : t("analysis.startPosition")}
          <strong className="rounded-md bg-white/10 px-2 py-1 text-base">{score(point)}</strong>
        </span>
      </div>
      <p className="mt-1 text-xs text-white/65">{t("analysis.chart.subtitle")}</p>
      <div className="relative my-3 h-32 rounded-lg bg-black/25 sm:h-40">
        <svg className="absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="eval-fill" x1="0" x2="0" y1="0" y2="100" gradientUnits="userSpaceOnUse">
              <stop offset="50%" stopColor="#e2e8f0" />
              <stop offset="50%" stopColor="#9584ff" />
            </linearGradient>
          </defs>
          <path d="M0 50 H100" stroke="#ffffff55" vectorEffect="non-scaling-stroke" />
          {phases.slice(1).map(p => <path key={p.ply} d={`M${x(p)} 0V100`} stroke="#ffffff44" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />)}
          <polygon points={`0,50 ${line} 100,50`} fill="url(#eval-fill)" opacity=".27" />
          <polyline points={line} fill="none" stroke="#c4b5fd" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </svg>
        {points.map(p => p.quality && colors[p.quality] && (
          <span key={p.ply} className="absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full"
            style={{ left: x(p) + "%", top: y(p) + "%", backgroundColor: colors[p.quality] }} />
        ))}
        <div className="absolute inset-y-0 w-px bg-white/60" style={{ left: x(point) + "%" }}>
          <span className="absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-[#7966fa]" style={{ top: y(point) + "%" }} />
        </div>
        <div role="slider" tabIndex={0} aria-label={t("analysis.chart.aria")} aria-valuemin={0} aria-valuemax={last}
          aria-valuenow={current.ply} aria-valuetext={t("analysis.chart.pointAria", { ply: current.ply, score: score(current) })}
          className="absolute inset-0 cursor-crosshair touch-pan-y rounded-lg"
          onKeyDown={event => {
            const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, Home: -last, End: last }[event.key];
            if (step === undefined) return;
            event.preventDefault();
            event.stopPropagation();
            setHover(undefined);
            onPointClick(points[Math.max(0, Math.min(last, current.ply + step))]);
          }}
          onPointerMove={event => {
            if (event.pointerType === "touch") return;
            const rect = event.currentTarget.getBoundingClientRect();
            setHover(Math.round((event.clientX - rect.left) / rect.width * last));
          }}
          onPointerLeave={() => setHover(undefined)}
          onClick={event => {
            const rect = event.currentTarget.getBoundingClientRect();
            const p = points[Math.round((event.clientX - rect.left) / rect.width * last)];
            if (p) onPointClick(p);
          }} />
      </div>
      <div className="flex flex-wrap justify-between gap-2 text-xs text-white/70 tabular-nums">
        {point.phase && <span>{t("analysis." + point.phase)}</span>}
        {point.terminal && <span>{t("analysis.terminal." + point.terminal)}</span>}
        {point.depth != null && <span>{t("analysis.chart.depth")} {point.depth}</span>}
        {point.nodes != null && <span>{t("analysis.chart.nodes")} {point.nodes.toLocaleString(i18n.language)}</span>}
      </div>
    </section>
  );
}
