export const HOT_STREAK_DAYS = 4;
const DAY = 86_400_000;
const GUEST_STREAK = "chesson.guestPuzzleStreak.v1";

// The API supplies calendar dates in the player's zone. Step over dates in UTC
// so daylight saving changes never shorten or extend a day.
export function puzzleStreakDays(today: string, activity: Record<string, { total: number }>) {
  let days = 0;
  const end = Date.parse(today);
  for (let i = 0; i < 365; i++) {
    const key = new Date(end - i * DAY).toISOString().slice(0, 10);
    if (activity[key]?.total > 0) days++;
    else if (i !== 0) break; // Today is still in progress.
  }
  return days;
}

function localDay() {
  const now = new Date();
  return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / DAY;
}

export function guestPuzzleStreak(solved = false): number {
  try {
    const today = localDay();
    const saved = JSON.parse(localStorage.getItem(GUEST_STREAK) || "null");
    const count = Number.isSafeInteger(saved?.count) && saved.count > 0 ? saved.count : 0;
    if (saved?.day === today && count) return count;
    const previous = saved?.day === today - 1 ? count : 0;
    if (!solved) return previous;
    localStorage.setItem(GUEST_STREAK, JSON.stringify({ day: today, count: previous + 1 }));
    return previous + 1;
  } catch {
    return 0;
  }
}
