import type { Elysia } from 'elysia';
import { model, Schema } from 'mongoose';
import { getDailyStatsRange, isStatsPeriod, type StatsPeriod } from './adminGameStats';

// Keep only the Moscow day and its total. Removing a relationship must not rewrite history.
const FriendshipDay = model('FriendshipDay', new Schema({
  _id: { type: String, required: true },
  count: { type: Number, required: true },
}, { versionKey: false }));

export async function recordFriendship(now = new Date()) {
  const date = new Date(now.getTime() + 3 * 3600000).toISOString().slice(0, 10);
  await FriendshipDay.updateOne({ _id: date }, { $inc: { count: 1 } }, { upsert: true });
}

export async function getDailyFriendships(period: StatsPeriod, now = new Date()) {
  const { dates } = getDailyStatsRange(period, now);
  const rows = await FriendshipDay.find({ _id: { $gte: dates[0], $lte: dates[dates.length - 1] } }).lean();
  const totals = new Map(rows.map(row => [row._id, row.count]));
  return dates.map(date => ({ date, count: totals.get(date) ?? 0 }));
}

export function registerFriendshipStats(app: Elysia, hasAdminAccess: (headers: unknown) => boolean) {
  app.get('/api/admin/stats/friendships/daily', async ({ headers, query, set }) => {
    set.headers['Cache-Control'] = 'no-store';
    if (!hasAdminAccess(headers)) {
      set.status = 401;
      return { success: false, error: 'Unauthorized' };
    }
    const { period = 'month' } = query;
    if (!isStatsPeriod(period)) {
      set.status = 400;
      return { success: false, error: 'Invalid friendship stats period' };
    }
    try {
      return { success: true, days: await getDailyFriendships(period) };
    } catch (error) {
      console.error('Admin daily friendship stats error:', error);
      set.status = 500;
      return { success: false, error: 'Failed to get daily friendship stats' };
    }
  });
}
