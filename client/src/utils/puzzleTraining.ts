import { guestPuzzleStreak } from "./puzzleStreak";
import { API_PREFIX } from "../constants/api";
import type { MoveData } from "../types";
import type { PuzzleDifficulty, PuzzleListItem } from "../types/puzzle";
import { getRecentPuzzleIds } from "./recentPuzzles";

export const timedDurations = [10, 20, 30] as const;
export const timedIncrements = [0, 1, 2, 3, 5, 10] as const;
export const modes = ["all", "progressive", "easy", "medium", "hard"] as const;
export type PuzzleMode = typeof modes[number];
export type PuzzleSeries = { mode: PuzzleMode; solved: number; remaining: string[] };

const RESULT_KEY = "chesson.puzzleResults.v1";
const TIMED_SETTINGS_KEY = "chesson.timedPuzzleSettings.v1";
export const RESULT_LIMIT = 30;

export function readTimedSettings(): { seconds: number; increment: number } {
  try {
    const saved = JSON.parse(localStorage.getItem(TIMED_SETTINGS_KEY) ?? "null");
    if (timedDurations.includes(saved?.seconds) && timedIncrements.includes(saved?.increment)) {
      return { seconds: saved.seconds, increment: saved.increment };
    }
  } catch {
    // Missing storage or malformed settings should not prevent a new run.
  }
  return { seconds: timedDurations[0], increment: timedIncrements[0] };
}

export function saveTimedSettings(seconds: number, increment: number) {
  try {
    localStorage.setItem(TIMED_SETTINGS_KEY, JSON.stringify({ seconds, increment }));
  } catch {
    // Play with the selected settings even when persistent storage is blocked.
  }
}

export function readResults(): boolean[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(RESULT_KEY) ?? "[]");
    return Array.isArray(data) ? data.filter(value => typeof value === "boolean").slice(-RESULT_LIMIT) : [];
  } catch {
    return [];
  }
}

export function recordResult(clean: boolean) {
  guestPuzzleStreak(true);
  try {
    localStorage.setItem(RESULT_KEY, JSON.stringify([...readResults(), clean].slice(-RESULT_LIMIT)));
  } catch {
    // Training still works when the browser disallows persistent storage.
  }
}

const pending = new Set<Promise<void>>();

export function trackCompletion(task: Promise<void>) {
  pending.add(task);
  void task.finally(() => pending.delete(task));
}

export function playerMoves(history: MoveData[]) {
  return history.filter((_, index) => index % 2 === 0).map(({ from, to }) => [...from, ...to]);
}

export async function waitForCompletions() {
  if (!pending.size) return;
  // A slow background save must not hold the entire profile open indefinitely.
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      Promise.all(pending),
      new Promise(resolve => { timer = setTimeout(resolve, 3000); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export function reportPuzzleCompletion(puzzleId: string, history: MoveData[], clean: boolean) {
  const attemptId = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join("");
  const moves = playerMoves(history);
  const task = fetch(`${API_PREFIX}/puzzles/${puzzleId}/complete`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ attemptId, moves, clean }),
    keepalive: true,
  }).then(response => response.json()).then(data => {
    if (data.success && !data.personal) recordResult(clean);
  }).catch(() => undefined);

  trackCompletion(task);
}

export type PuzzleResults = { results: boolean[]; account: "guest" | "signedIn" | "unknown" };

export async function loadResults(signal: AbortSignal): Promise<PuzzleResults> {
  await waitForCompletions();
  try {
    const response = await fetch(`${API_PREFIX}/auth/puzzle-results`, { credentials: "include", signal });
    const data = await response.json();
    if (response.ok && data.success) {
      if (Array.isArray(data.results)) return { results: data.results, account: "signedIn" };
      if (data.results === null) return { results: readResults(), account: "guest" };
    }
  } catch {
    // Older servers only have local results.
  }
  return { results: readResults(), account: "unknown" };
}

export function levelFor(mode: PuzzleMode, solved: number): PuzzleDifficulty | "all" {
  if (mode !== "progressive") return mode;
  return solved < 5 ? "easy" : solved < 10 ? "medium" : "hard";
}

// Only keep IDs in the route state. A new round starts once this level is exhausted.
async function loadRound(level: PuzzleDifficulty | "all", exclude: Set<string>) {
  const ids = new Set<string>();
  for (let page = 1; ; page++) {
    const response = await fetch(`${API_PREFIX}/puzzles?status=draft,published&limit=100&page=${page}`);
    const data = await response.json();
    if (!response.ok || !data.success) throw new Error("Puzzle list unavailable");
    for (const item of data.puzzles as PuzzleListItem[]) {
      if ((level === "all" || item.difficulty === level) && !exclude.has(item.id)) ids.add(item.id);
    }
    if (!data.puzzles.length || page >= (data.pagination?.totalPages ?? 1)) break;
  }

  const queue = [...ids];
  for (let i = queue.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [queue[i], queue[j]] = [queue[j], queue[i]];
  }
  // Prefer unseen positions, then replay the least recently seen ones first.
  const recent = getRecentPuzzleIds();
  return queue.sort((a, b) => recent.indexOf(a) - recent.indexOf(b));
}

export async function nextPuzzle(series: PuzzleSeries, solvedCurrent = false, exclude = new Set<string>()) {
  const { mode } = series;
  const solved = series.solved + Number(solvedCurrent);
  const level = levelFor(mode, solved);
  const queue = level === levelFor(mode, series.solved)
    ? series.remaining.filter(id => !exclude.has(id))
    : [];
  const [id, ...remaining] = queue.length ? queue : await loadRound(level, exclude);
  if (!id) return null;
  return { pathname: `/puzzles/${id}`, state: { mode, solved, remaining } };
}
