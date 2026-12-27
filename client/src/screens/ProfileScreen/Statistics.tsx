import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { timedDurations, timedIncrements } from "../../utils/puzzleTraining";
import { PuzzleAccuracy } from "../../components/PuzzleAccuracy";
import { percent, useDuration, type GameStats, type PuzzleStats } from "./profileData";

export function Overview({ games: g }: { games: GameStats }) {
  const { t } = useTranslation();
  const duration = useDuration();
  return <section className="pf-panel pf-summary" aria-live="polite">
    <div><span>{t("profile.year")}</span><strong>{g.games}</strong><small>{duration(g.durationMs)}</small></div>
    <div><span>{t("profile.winRate")}</span><strong className="pf-win">{percent(g.wins, g.games)}</strong>
      <small>{t("profile.wins")} {g.wins}</small></div>
    <div><span>{t("profile.activeDays")}</span><strong>{g.activeDays}</strong>
      <small>{t("profile.lastMonth", {count: g.activeLast30})}</small></div>
    <div><span>{t("profile.streak")}</span><strong>{g.streak}</strong>
      <small>{t("profile.record", {count: g.record})}</small></div>
  </section>;
}

export function Outcomes({ games: g }: { games: GameStats }) {
  const { t } = useTranslation();
  const duration = useDuration();
  const results = { wins: g.wins, draws: g.draws, losses: g.games - g.wins - g.draws };
  return <section className="pf-panel">
    <h2>{t("profile.outcomes")}</h2>
    <div className="pf-bar" aria-hidden="true">
      {Object.entries(results).map(([key, n]) => <i key={key} className={"pf-" + key} style={{flex: n}} />)}
    </div>
    <div className="pf-between pf-counts">
      {Object.entries(results).map(([key, n]) => <span key={key}>
        <i className={"pf-" + key} />{t("profile." + key)} <b>{n}</b>
      </span>)}
    </div>
    <dl className="pf-list">
      {(["white", "black"] as const).map(color => <div key={color}>
        <dt>{t("profile.win" + color)}</dt>
        <dd><small>{g[color].wins} / {g[color].games}</small>{percent(g[color].wins, g[color].games)}</dd>
      </div>)}
      <div><dt>{t("profile.winRecord")}</dt><dd>{g.winRecord}</dd></div>
      <div><dt>{t("profile.mates")}</dt><dd>{g.mates}</dd></div>
      <div><dt>{t("profile.resignations")}</dt><dd>{g.resignations}</dd></div>
      <div><dt>{t("profile.timeouts")}</dt><dd>{g.timeouts}</dd></div>
      <div><dt>{t("profile.favorite")}</dt><dd>{g.favorite ?? "—"}</dd></div>
      <div><dt>{t("profile.average")}</dt><dd>{duration(g.durationMs / g.timedGames)}</dd></div>
      <div><dt>{t("profile.moveAccuracy")} <small>({t("profile.gameCount", {count: g.analyzed})})</small></dt>
        <dd>{g.analyzed ? Math.round(g.accuracySum / g.analyzed) + "%" : "—"}</dd></div>
    </dl>
  </section>;
}

export function Training({ puzzles: p }: { puzzles: PuzzleStats }) {
  const { t } = useTranslation();
  return <section className="pf-panel">
    <div className="pf-between">
      <h2>{t("profile.puzzles")}</h2>
      <Link className="pf-action" to="/puzzles">{t("profile.practice")} →</Link>
    </div>
    <div className="pf-training">
      <div>
        <PuzzleAccuracy results={p.recent} />
        <p>{t("profile.accuracyNote")}</p>
      </div>
      <div>
        <div className="pf-between pf-totals">
          <div>{t("profile.completed")}<b>{p.total}</b></div>
          <div>{t("profile.clean")}<b>{p.clean}</b></div>
          <div>{t("profile.bestRun")}<b>{p.record}</b></div>
        </div>
        <dl className="pf-list">
          {(["easy","medium","hard"] as const).map(level => {
            const row = p.levels[level];
            return <div key={level}><dt>{t("puzzles.mode." + level)}</dt>
              <dd><small>{row.clean} / {row.total}</small>{percent(row.clean, row.total)}</dd></div>;
          })}
        </dl>
      </div>
    </div>
    <div className="mt-5 border-t border-white/10 pt-4">
      <h3 className="mb-3 text-base font-semibold">{t("timed.records")}</h3>
      <dl className="grid grid-cols-3 gap-2 sm:gap-4">
        {timedIncrements.flatMap(increment => timedDurations.map(seconds => {
          const key = increment ? `s${seconds}i${increment}` : `s${seconds}`;
          const best = p.timedRecords?.[key];
          if (increment && !best) return null;
          return <div className="rounded-2xl border border-sky-200/10 bg-sky-300/5 px-1 py-3 text-center" key={key}>
            <dt className="text-xs text-sky-200 sm:text-sm">
              {t("profile.seconds", { count: seconds })}
              {increment > 0 && ` + ${t("profile.seconds", { count: increment })}`}
            </dt>
            <dd className="mt-1 text-2xl font-bold tabular-nums">{best ?? "—"}</dd>
          </div>;
        }))}
      </dl>
    </div>
  </section>;
}
