import { expect, test } from 'bun:test';
import mongoose, { Types } from 'mongoose';
import { GameAnalysis } from '../models/GameAnalysis';
import { getDailyAnalysisCounts } from '../utils/adminAnalysisStats';

const port = Number(process.env.GAME_PRIVACY_TEST_PORT);

test.skipIf(!port || process.env.WITHOUT_MONGO === 'true')(
  'daily analyses count games by first request in Moscow time, including empty days and current statuses',
  async () => {
    const name = 'chesson_test_' + new Types.ObjectId();
    await mongoose.connect(`mongodb://127.0.0.1:${port}/${name}`, { serverSelectionTimeoutMS: 2000 });
    try {
      const now = new Date('2026-03-31T12:00:00Z');
      await GameAnalysis.insertMany([
        { gameId: 'previous', createdAt: new Date('2026-02-28T20:59:59Z'), status: 'done' },
        { gameId: 'retry', createdAt: new Date('2026-02-28T21:00:00Z'), status: 'failed' },
        { gameId: 'first', createdAt: new Date('2026-03-30T21:00:00Z'), status: 'running' },
        { gameId: 'second', createdAt: new Date('2026-03-31T00:00:00Z'), status: 'failed' },
        { gameId: 'third', createdAt: now, status: 'done' },
        { gameId: 'future', createdAt: new Date(now.getTime() + 1000), status: 'done' },
      ]);
      await GameAnalysis.updateOne({ gameId: 'retry' }, { $set: { status: 'done', startedAt: now } });

      const month = await getDailyAnalysisCounts('month', now);
      expect(month).toHaveLength(31);
      expect(month[0]).toEqual({ date: '2026-03-01', count: 1, done: 1, running: 0, failed: 0 });
      expect(month[1]).toEqual({ date: '2026-03-02', count: 0, done: 0, running: 0, failed: 0 });
      expect(month[30]).toEqual({ date: '2026-03-31', count: 3, done: 1, running: 1, failed: 1 });
      expect(month.reduce((sum, day) => sum + day.count, 0)).toBe(4);

      const quarter = await getDailyAnalysisCounts('quarter', now);
      expect(quarter).toHaveLength(90);
      expect(quarter.reduce((sum, day) => sum + day.count, 0)).toBe(5);
      expect(await getDailyAnalysisCounts('year', now)).toHaveLength(365);
    } finally {
      if (mongoose.connection.name === name) await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
  },
);
