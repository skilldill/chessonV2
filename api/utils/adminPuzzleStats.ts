import { PuzzleCompletion } from '../models/PuzzleCompletion';
import { getDailyStatsRange, type StatsPeriod } from './adminGameStats';

export async function getDailyPuzzleCounts(period: StatsPeriod, now = new Date()) {
  const { since, dates } = getDailyStatsRange(period, now);
  const counts = await PuzzleCompletion.aggregate<{ _id: string; count: number }>([
    { $match: { solvedAt: { $gte: since, $lte: now } } },
    {
      $group: {
        _id: { $dateToString: { date: '$solvedAt', format: '%Y-%m-%d', timezone: 'Europe/Moscow' } },
        count: { $sum: 1 },
      },
    },
  ]);
  const countsByDate = new Map(counts.map(({ _id, count }) => [_id, count]));
  return dates.map(date => ({ date, count: countsByDate.get(date) ?? 0 }));
}
