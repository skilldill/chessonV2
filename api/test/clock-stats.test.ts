import { expect, test } from 'bun:test';
import { Elysia } from 'elysia';
import mongoose from 'mongoose';
import { getDailyClockOpens, isClockBatch } from '../models/ClockOpen';
import { registerClockStats } from '../utils/clockStats';

const app = new Elysia();
registerClockStats(app, headers => (headers as Record<string, string>)['x-test-admin'] === 'yes');
const event = { id: 'a'.repeat(32), date: '2025-03-01' };

function post(events: unknown) {
  return app.handle(new Request('http://localhost/api/clock/opens', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ events }),
  }));
}

function stats(period = 'month', authorized = true) {
  return app.handle(new Request('http://localhost/api/admin/stats/clock/daily?period=' + period, {
    headers: { 'x-test-admin': authorized ? 'yes' : 'no' },
  }));
}

test('clock analytics validates batches, Moscow dates and admin access', async () => {
  for (const events of [undefined, [], [null], [{ ...event, id: 'bad' }],
    [{ ...event, date: '2025-02-29' }], Array(101).fill(event)]) {
    expect((await post(events)).status).toBe(400);
  }
  expect(isClockBatch([event], new Date('2025-02-28T20:59:59Z'))).toBe(false);
  expect(isClockBatch([event], new Date('2025-02-28T21:00:00Z'))).toBe(true);
  expect((await stats('month', false)).status).toBe(401);
  expect((await stats('day')).status).toBe(400);
});

const port = Number(process.env.GAME_PRIVACY_TEST_PORT);
test.skipIf(!port || process.env.WITHOUT_MONGO === 'true')('offline opens survive retries and keep the original day', async () => {
  const name = 'chesson_test_' + new mongoose.Types.ObjectId();
  await mongoose.connect('mongodb://127.0.0.1:' + port + '/' + name, { serverSelectionTimeoutMS: 3000 });
  try {
    const events = [event, { ...event, id: 'b'.repeat(32) }, { date: '2025-03-03', id: 'c'.repeat(32) }];
    expect(await (await post(events)).json()).toEqual({ success: true });
    expect((await post(events)).status).toBe(200);
    expect((await post([{ ...event, date: '2025-03-10' }])).status).toBe(200);
    const days = await getDailyClockOpens('month', new Date('2025-03-31T12:00:00Z'));
    expect(days.slice(0, 3)).toEqual([
      { date: '2025-03-01', count: 2 },
      { date: '2025-03-02', count: 0 },
      { date: '2025-03-03', count: 1 },
    ]);
    expect(days.reduce((sum, day) => sum + day.count, 0)).toBe(3);
    const today = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10);
    expect((await post([{ date: today, id: 'd'.repeat(32) }])).status).toBe(200);
    for (const period of ['month', 'quarter', 'year']) {
      const result = await (await stats(period)).json();
      expect(result.days.at(-1)).toEqual({ date: today, count: 1 });
    }
  } finally {
    if (mongoose.connection.name === name) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});
