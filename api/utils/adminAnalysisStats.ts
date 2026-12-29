import { GameAnalysis, type AnalysisStatus } from '../models/GameAnalysis';
import { getDailyStatsRange, type StatsPeriod } from './adminGameStats';

type Counts = Record<AnalysisStatus, number> & { count: number };

export async function getDailyAnalysisCounts(period: StatsPeriod, now = new Date()) {
  const { since, dates } = getDailyStatsRange(period, now);
  // There is one document per game. Retries and version upgrades reset startedAt.
  const rows = await GameAnalysis.aggregate<Counts & { _id: string }>([
    { $match: { createdAt: { $gte: since, $lte: now } } },
    {
      $group: {
        _id: { $dateToString: { date: '$createdAt', format: '%Y-%m-%d', timezone: 'Europe/Moscow' } },
        count: { $sum: 1 },
        done: { $sum: { $cond: [{ $eq: ['$status', 'done'] }, 1, 0] } },
        running: { $sum: { $cond: [{ $eq: ['$status', 'running'] }, 1, 0] } },
        failed: { $sum: { $cond: [{ $eq: ['$status', 'failed'] }, 1, 0] } },
      },
    },
  ]);
  const byDate = new Map(rows.map(row => [row._id, row]));
  return dates.map(date => {
    const { count = 0, done = 0, running = 0, failed = 0 } = byDate.get(date) ?? {};
    return { date, count, done, running, failed };
  });
}
