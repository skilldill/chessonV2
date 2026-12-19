import { API_PREFIX } from "../constants/api";
import type { PuzzleDifficulty, PuzzleListItem } from "../types/puzzle";
import { getRecentPuzzleIds } from "./recentPuzzles";

export const modes = ["all", "progressive", "easy", "medium", "hard"] as const;
export type PuzzleMode = typeof modes[number];
export type PuzzleSeries = { mode: PuzzleMode; solved: number; remaining: string[] };

const RESULT_KEY = "chesson.puzzleResults.v1";
export const RESULT_LIMIT = 30;

export function readResults(): boolean[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(RESULT_KEY) ?? "[]");
    return Array.isArray(data) ? data.filter(value => typeof value === "boolean").slice(-RESULT_LIMIT) : [];
  } catch {
    return [];
  }
}

export function recordResult(clean: boolean) {
  try {
    localStorage.setItem(RESULT_KEY, JSON.stringify([...readResults(), clean].slice(-RESULT_LIMIT)));
  } catch {
    // Training still works when the browser disallows persistent storage.
  }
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
