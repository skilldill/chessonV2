import type { Elysia } from 'elysia';
import { getDailyClockOpens, isClockBatch, recordClockOpens } from '../models/ClockOpen';
import { isStatsPeriod } from './adminGameStats';

export function registerClockStats(app: Elysia, hasAdminAccess: (headers: unknown) => boolean) {
  app.post('/api/clock/opens', async ({ body, set }) => {
    const events = (body as { events?: unknown } | null)?.events;
    if (!isClockBatch(events)) {
      set.status = 400;
      return { success: false, error: 'Invalid clock openings' };
    }

    try {
      await recordClockOpens(events);
      return { success: true };
    } catch (error) {
      console.error('Clock openings write error:', error);
      set.status = 500;
      return { success: false, error: 'Failed to record clock openings' };
    }
  });

  app.get('/api/admin/stats/clock/daily', async ({ headers, query, set }) => {
    if (!hasAdminAccess(headers)) {
      set.status = 401;
      return { success: false, error: 'Unauthorized' };
    }

    const { period = 'month' } = query;
    if (!isStatsPeriod(period)) {
      set.status = 400;
      return { success: false, error: 'Invalid clock stats period' };
    }

    set.headers['Cache-Control'] = 'no-store';
    try {
      return { success: true, days: await getDailyClockOpens(period) };
    } catch (error) {
      console.error('Admin daily clock stats error:', error);
      set.status = 500;
      return { success: false, error: 'Failed to get daily clock stats' };
    }
  });
}
