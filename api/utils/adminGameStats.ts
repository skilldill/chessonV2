import { Game, gameStartSources, type GameStartSource } from '../models/Game';

const monthsByPeriod = { month: 1, quarter: 3, year: 12 };
const dayMs = 24 * 60 * 60 * 1000;
const moscowOffsetMs = 3 * 60 * 60 * 1000;

export type StatsPeriod = keyof typeof monthsByPeriod;

export function isStatsPeriod(period: unknown): period is StatsPeriod {
  return period === 'month' || period === 'quarter' || period === 'year';
}

export function getDailyStatsRange(period: StatsPeriod, now: Date) {
  // Use UTC arithmetic on Moscow calendar dates so the server's timezone is irrelevant.
  const today = new Date(now.getTime() + moscowOffsetMs);
  today.setUTCHours(0, 0, 0, 0);

  const start = new Date(today);
  start.setUTCDate(1);
  start.setUTCMonth(start.getUTCMonth() - monthsByPeriod[period]);
  const lastDayOfMonth = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
  // Exclude the comparison date and include today. Clamp at the end of shorter months.
  start.setUTCDate(Math.min(today.getUTCDate(), lastDayOfMonth) + 1);

  const firstDay = start.getTime();
  const dates = Array.from({ length: (today.getTime() - firstDay) / dayMs + 1 }, (_, index) =>
    new Date(firstDay + index * dayMs).toISOString().slice(0, 10)
  );
  return { since: new Date(firstDay - moscowOffsetMs), dates };
}

export async function getDailyGameCounts(period: StatsPeriod, now = new Date()) {
  const { since, dates } = getDailyStatsRange(period, now);
  const startCounters = Object.fromEntries(gameStartSources.map(source => [
    source, { $sum: { $cond: [{ $eq: ['$startedVia', source] }, 1, 0] } },
  ]));
  const counts = await Game.aggregate<{ _id: string; count: number; withBot: number; betweenPlayers: number } & Record<GameStartSource, number>>([
    {
      $match: {
        endedAt: { $gte: since, $lte: now },
        'result.resultType': { $exists: true }
      }
    },
    {
      $group: {
        _id: { $dateToString: { date: '$endedAt', format: '%Y-%m-%d', timezone: 'Europe/Moscow' } },
        count: { $sum: 1 },
        withBot: { $sum: { $cond: [{ $eq: ['$vsBot', true] }, 1, 0] } },
        betweenPlayers: { $sum: { $cond: [{ $eq: ['$vsBot', false] }, 1, 0] } },
        ...startCounters
      }
    }
  ]);
  const countsByDate = new Map(counts.map(row => [row._id, row]));
  return dates.map(date => {
    const row = countsByDate.get(date);
    const { count = 0, withBot = 0, betweenPlayers = 0 } = row ?? {};
    const startCounts = Object.fromEntries(gameStartSources.map(source => [source, row?.[source] ?? 0]));
    const knownStarts = Object.values(startCounts).reduce((total, count) => total + count, 0);
    return {
      date, count, withBot, betweenPlayers,
      unclassified: count - withBot - betweenPlayers,
      startedVia: { ...startCounts, unclassified: count - knownStarts }
    };
  });
}
