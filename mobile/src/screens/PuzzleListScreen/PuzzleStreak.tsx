import { useTranslation } from "react-i18next";
import { Flame, StreakFire } from "../../components/StreakFire";
import { HOT_STREAK_DAYS } from "../../utils/puzzleStreak";

export function PuzzleStreak({ days, retry }: { days?: number; retry?: () => void }) {
  const { t } = useTranslation();
  const stage = days === undefined || days < 2 ? "idle" : days < HOT_STREAK_DAYS ? "warm" : "hot";
  return <section className="puzzle-streak" data-stage={stage} aria-label={t("puzzles.streak")}>
    <h2 className="streak-title">{t("puzzles.streak")}</h2>
    {retry ? <button type="button" className="min-h-10 cursor-pointer font-semibold underline" onClick={retry}>
      {t("puzzles.retry")}
    </button> : <div className="streak-value">
      {stage === "warm" && <Flame />}
      <strong data-long={days !== undefined && days >= 10}>{days ?? "—"} {days !== undefined && <span>{t("puzzles.streakDays", { count: days })}</span>}</strong>
    </div>}
    {stage === "hot" && <StreakFire />}
  </section>;
}
