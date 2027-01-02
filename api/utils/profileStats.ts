import type { IGame } from '../models/Game';

export const DAY = 86_400_000;
export type Opposition = 'all' | 'human' | 'bot';
type GameRow = Pick<IGame, 'roomId' | 'whitePlayer' | 'result' | 'startedAt' | 'endedAt' | 'vsBot' | 'timer' | 'gameMode'>;
type PuzzleRow = { solvedAt: Date; clean: boolean; difficulty: 'easy' | 'medium' | 'hard' };

export function localDays(zone: string, now = new Date()) {
  const format = new Intl.DateTimeFormat('sv-SE', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
  });
  const key = (date: Date) => format.format(date);
  const today = key(now);
  const start = new Date(Date.parse(today) - 364 * DAY).toISOString().slice(0, 10);
  return { key, today, start };
}

export function gameTimeControl(game: Pick<GameRow, 'timer'>, color: 'white' | 'black') {
  const timer = game.timer;
  if (!timer) return null;
  const seconds = color === 'white' ? timer.initialWhiteTime : timer.initialBlackTime;
  const increment = color === 'white' ? timer.whiteIncrement : timer.blackIncrement;
  return seconds > 0 ? `${Number((seconds / 60).toFixed(2))}+${increment || 0}` : null;
}

export function gameFinish({ result, gameMode, timer }: Pick<GameRow, 'result' | 'gameMode' | 'timer'>) {
  if (result.resultType === 'mat' && gameMode === 'twoQueens') return 'elimination';
  if (result.reason === 'disconnect' && result.winColor) return 'disconnect';
  // Clock expiry is stored as resignation with a negative clock for the loser.
  if (result.resultType === 'resignation') {
    const remaining = result.winColor === 'white' ? timer?.blackTime : timer?.whiteTime;
    if (remaining !== undefined && remaining < 0) return 'timeout';
  }
  return result.resultType;
}

function totals() {
  return {
    games: 0, wins: 0, draws: 0, mates: 0, resignations: 0, timeouts: 0, durationMs: 0, timedGames: 0,
    white: { games: 0, wins: 0 }, black: { games: 0, wins: 0 },
    activeDays: 0, activeLast30: 0, streak: 0, record: 0, winRecord: 0,
    analyzed: 0, accuracySum: 0, favorite: null as string | null,
    activity: {} as Record<string, number>,
  };
}

function streaks(stats: ReturnType<typeof totals>, today: string) {
  const end = Date.parse(today);
  let prev = 0;
  let run = 0;
  for (const key of Object.keys(stats.activity).sort()) {
    const day = Date.parse(key);
    stats.activeDays++;
    if (end - day < 30 * DAY) stats.activeLast30++;
    run = day - prev === DAY ? run + 1 : 1;
    stats.record = Math.max(stats.record, run);
    prev = day;
  }
  // An unplayed day only breaks a streak once that local day ends.
  stats.streak = end - prev <= DAY ? run : 0;
}

// Both statistics functions consume rows ordered oldest first.
export function gameStats(games: GameRow[], userId: string, days: ReturnType<typeof localDays>,
  analyzed = new Map<string, { white?: number; black?: number }>()) {
  const stats = { all: totals(), bot: totals(), human: totals() };
  const wins = { all: 0, bot: 0, human: 0 };
  const controls = { all: new Map<string, number>(), bot: new Map<string, number>(), human: new Map<string, number>() };
  for (const game of games) {
    const key = days.key(game.endedAt);
    if (key < days.start || key > days.today) continue;
    const color = game.whitePlayer?.userId?.toString() === userId ? 'white' : 'black';
    const control = gameTimeControl(game, color);
    const finish = gameFinish(game);
    const duration = game.endedAt.getTime() - game.startedAt?.getTime();
    const accuracy = analyzed.get(game.roomId)?.[color];
    const groups: Opposition[] = ['all'];
    // Historical records without vsBot cannot be assigned to either filter reliably.
    if (typeof game.vsBot === 'boolean') groups.push(game.vsBot ? 'bot' : 'human');
    for (const group of groups) {
      const row = stats[group];
      row.games++;
      row[color].games++;
      row.activity[key] = (row.activity[key] || 0) + 1;
      if (game.result.winColor === color) {
        row.wins++;
        row[color].wins++;
        row.winRecord = Math.max(row.winRecord, ++wins[group]);
        if (finish === 'mat') row.mates++;
        if (finish === 'timeout') row.timeouts++;
        if (finish === 'resignation') row.resignations++;
      } else {
        wins[group] = 0;
        if (!game.result.winColor) row.draws++;
      }
      if (duration > 0) {
        row.durationMs += duration;
        row.timedGames++;
      }
      if (control) {
        const counts = controls[group];
        const count = (counts.get(control) || 0) + 1;
        counts.set(control, count);
        if (!row.favorite || count >= counts.get(row.favorite)!) row.favorite = control;
      }
      if (typeof accuracy === 'number' && Number.isFinite(accuracy)) {
        row.analyzed++;
        row.accuracySum += accuracy;
      }
    }
  }
  for (const row of Object.values(stats)) streaks(row, days.today);
  return stats;
}

// Read newest first and stop at the first missed day. Today is still in progress.
export async function recentPuzzleDays(
  rows: AsyncIterable<{ solvedAt: Date }>,
  days: ReturnType<typeof localDays>,
) {
  const activity: Record<string, { total: number }> = {};
  let previous = Date.parse(days.today);
  for await (const { solvedAt } of rows) {
    const key = days.key(solvedAt);
    if (key > days.today) continue;
    const date = Date.parse(key);
    if (key < days.start || previous - date > DAY) break;
    (activity[key] ??= { total: 0 }).total++;
    previous = date;
  }
  return activity;
}

export function puzzleStats(rows: PuzzleRow[], days: ReturnType<typeof localDays>) {
  const level = () => ({ total: 0, clean: 0 });
  const levels = { easy: level(), medium: level(), hard: level() };
  const activity: Record<string, ReturnType<typeof level>> = {};
  let clean = 0, run = 0, record = 0;
  for (const row of rows) {
    const key = days.key(row.solvedAt);
    const group = levels[row.difficulty];
    group.total++;
    if (row.clean) {
      clean++;
      group.clean++;
      record = Math.max(record, ++run);
    } else run = 0;
    if (key >= days.start && key <= days.today) {
      const day = activity[key] ??= level();
      day.total++;
      if (row.clean) day.clean++;
    }
  }
  return { total: rows.length, clean, record, levels, activity, recent: rows.slice(-30).map(row => row.clean) };
}
