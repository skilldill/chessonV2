import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { PuzzleAccuracy } from "../../components/PuzzleAccuracy";
import { guestPuzzleStreak, puzzleStreakDays } from "../../utils/puzzleStreak";
import type { PuzzleResults } from "../../utils/puzzleTraining";
import { useProfileStats } from "../ProfileScreen/profileData";
import { PuzzleStreak } from "./PuzzleStreak";

function AccountStreak() {
  const { data, failed, retry } = useProfileStats();
  const days = data && puzzleStreakDays(data.today, data.puzzles.activity);
  return <PuzzleStreak days={days} retry={failed ? retry : undefined} />;
}

function GuestStreak() {
  const { t } = useTranslation();
  return <section className="streak-guest" aria-label={t("puzzles.streak")}>
    <div className="streak-preview" aria-hidden="true">
      <PuzzleStreak days={guestPuzzleStreak()} />
    </div>
    <p>{t("puzzles.streakSignIn")}</p>
    <Link to={{ pathname: "/login", state: { returnTo: "/puzzles" } }}>
      {t("auth.signIn")}
    </Link>
  </section>;
}

export function PuzzleOverview({ summary, retry }: { summary?: PuzzleResults; retry: () => void }) {
  return <div className="puzzle-metrics">
    {summary ? <PuzzleAccuracy results={summary.results} compact /> : (
      <div className="winter-card animate-pulse" data-tone="green" aria-busy />
    )}
    {summary?.account === "signedIn" ? <AccountStreak />
      : summary?.account === "guest" ? <GuestStreak />
      : <PuzzleStreak retry={summary?.account === "unknown" ? retry : undefined} />}
  </div>;
}
