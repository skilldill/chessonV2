import { Game } from '../models/Game';

const monthsByPeriod = { month: 1, quarter: 3, year: 12 };
const dayMs = 24 * 60 * 60 * 1000;
const moscowOffsetMs = 3 * 60 * 60 * 1000;

export async function getDailyGameCounts(period: keyof typeof monthsByPeriod, now = new Date()) {
  // Use UTC arithmetic on Moscow calendar dates so the server's timezone is irrelevant.
  const today = new Date(now.getTime() + moscowOffsetMs);
  today.setUTCHours(0, 0, 0, 0);

  const start = new Date(today);
  start.setUTCDate(1);
  start.setUTCMonth(start.getUTCMonth() - monthsByPeriod[period]);
  const lastDayOfMonth = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
  // Exclude the comparison date and include today. Clamp at the end of shorter months.
  start.setUTCDate(Math.min(today.getUTCDate(), lastDayOfMonth) + 1);

  const counts = await Game.aggregate<{ _id: string; count: number }>([
    {
      $match: {
        endedAt: { $gte: new Date(start.getTime() - moscowOffsetMs), $lte: now },
        'result.resultType': { $exists: true }
      }
    },
    {
      $group: {
        _id: { $dateToString: { date: '$endedAt', format: '%Y-%m-%d', timezone: 'Europe/Moscow' } },
        count: { $sum: 1 }
      }
    }
  ]);
  const countsByDate = new Map(counts.map(({ _id, count }) => [_id, count]));

  const days = [];
  for (let day = start.getTime(); day <= today.getTime(); day += dayMs) {
    const date = new Date(day).toISOString().slice(0, 10);
    days.push({ date, count: countsByDate.get(date) ?? 0 });
  }
  return days;
}
