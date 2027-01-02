import { useTranslation } from "react-i18next";
import { useEffect, useState } from "react";
import { API_PREFIX } from "../../constants/api";
import { HOT_STREAK_DAYS, puzzleStreakDays } from "../../utils/puzzleStreak";
import { waitForCompletions } from "../../utils/puzzleTraining";
import type { UserGame } from "../../hooks/useUserGames";
import type { UserTournament } from "../../hooks/useUserTournaments";
import type { PuzzleDifficulty } from "../../types/puzzle";

export type Opponent = "all" | "human" | "bot";
type Score = { games: number; wins: number };
export type GameStats = Score & {
  draws: number; mates: number; resignations: number; timeouts: number; durationMs: number; timedGames: number;
  white: Score; black: Score; activeDays: number; activeLast30: number; streak: number;
  record: number; winRecord: number; analyzed: number; accuracySum: number; favorite: string | null;
  activity: Record<string, number>;
};
type Solved = { total: number; clean: number };
export type PuzzleStats = Solved & {
  recent: boolean[]; record: number;
  timedRecords?: Record<string, number>;
  levels: Record<PuzzleDifficulty, Solved>; activity: Record<string, Solved>;
};
export type Stats = {
  today: string;
  total: number;
  games: Record<Opponent, GameStats>;
  puzzles: PuzzleStats;
};
type Pagination = { pagination: { total: number; totalPages: number } };
export type GamePage = Pagination & {
  games: (UserGame & { timeControl: string | null; finish: string; canAnalyze: boolean; vsBot?: boolean })[];
};
export type TournamentPage = Pagination & { tournaments: UserTournament[] };

export function useAccountData<T>(path: string, enabled = true) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ path: string; data?: T; failed?: boolean }>();
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    async function load() {
      if (path.startsWith("profile-stats")) await waitForCompletions();
      const response = await fetch(`${API_PREFIX}/auth/${path}`, {
        credentials: "include", signal: controller.signal,
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error("Profile data unavailable");
      if (!controller.signal.aborted) setState({ path, data });
    }
    void load().catch(() => {
      if (!controller.signal.aborted) setState({ path, failed: true });
    });
    return () => controller.abort();
  }, [path, attempt, enabled]);

  return {
    ...(enabled && state?.path === path ? state : {}),
    retry: () => { setState(undefined); setAttempt(value => value + 1); },
  };
}

function profileStatsPath() {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  return "profile-stats?zone=" + encodeURIComponent(zone);
}

export function useProfileStats() {
  return useAccountData<Stats>(profileStatsPath());
}

export function useHotPuzzleStreak(enabled: boolean) {
  type RecentDays = { today: string; puzzles: { activity: Record<string, { total: number }> } };
  const { data } = useAccountData<RecentDays>(profileStatsPath() + "&scope=recent-puzzle-days", enabled);
  const days = data ? puzzleStreakDays(data.today, data.puzzles.activity) : 0;
  return days >= HOT_STREAK_DAYS ? days : 0;
}

export const percent = (value: number, total: number) => total ? Math.round(100 * value / total) + "%" : "—";

export function dayRange(day: string | null) {
  if (!day) return "";
  const start = new Date(day + "T00:00:00");
  const end = new Date(start);
  end.setDate(start.getDate() + 1);
  return `&from=${start.getTime()}&until=${end.getTime()}`;
}

export function useDuration() {
  const { t } = useTranslation();
  return (ms: number) => {
    if (!ms) return "—";
    const seconds = Math.max(1, Math.round(ms / 1000));
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor(seconds / 60) % 60;
    const values = [hours, minutes, seconds % 60];
    return values.map((value, i) => value && (!hours || i < 2)
      ? t(["profile.hours", "profile.minutes", "profile.seconds"][i], { count: value }) : "").filter(Boolean).join(" ");
  };
}
