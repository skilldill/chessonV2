import { afterEach, describe, expect, mock, spyOn, test } from 'bun:test';
import { Elysia } from 'elysia';
import mongoose, { Types } from 'mongoose';
import { Puzzle } from '../models/Puzzle';
import { PuzzleCompletion } from '../models/PuzzleCompletion';
import { User } from '../models/User';
import { registerTimedPuzzles } from '../utils/timedPuzzles';

const account = new Types.ObjectId().toString();
const app = new Elysia();
registerTimedPuzzles(app, async headers => headers.cookie ? { userId: headers.cookie } : null);
const group = (difficulty: string, count: number) => Array.from({ length: count }, (_, i) => ({
  id: new Types.ObjectId().toString(), difficulty, solution: [{ from: [i % 8, 1], to: [i % 8, 2] }],
}));
const groups = { easy: group('easy', 5), medium: group('medium', 5), hard: group('hard', 90) };
const first = { clean: true, elapsedMs: 200, moves: [[0, 1, 0, 2]] };
const second = { clean: false, elapsedMs: 900, moves: [[1, 1, 1, 2]] };

function post(path: string, body: unknown, cookie = account) {
  return app.handle(new Request('http://localhost/api/puzzles/timed/' + path, {
    method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body),
  }));
}

function prepare(previous = 1, rows = groups) {
  const aggregate = spyOn(Puzzle.collection, 'aggregate').mockReturnValue({ toArray: async () => [rows] } as never);
  const write = spyOn(PuzzleCompletion.collection, 'bulkWrite').mockResolvedValue({} as never);
  const update = spyOn(User.collection, 'findOneAndUpdate').mockResolvedValue({
    timedRecords: { s10: previous, s20: previous, s30: previous },
  } as never);
  const now = Date.now();
  const clock = spyOn(Date, 'now').mockReturnValue(now);
  return { aggregate, write, update, advance: (ms: number) => clock.mockReturnValue(now + ms) };
}

afterEach(() => mock.restore());

describe('timed puzzles', () => {
  test('generates one ordered batch of 100 random published positions', async () => {
    const { aggregate } = prepare();
    const res = await post('start', { seconds: 10 });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.puzzles).toEqual([...groups.easy, ...groups.medium, ...groups.hard]);
    const pipeline = aggregate.mock.calls[0]![0]!;
    expect(pipeline[0]).toEqual({ $match: { isBlocked: { $ne: true }, status: 'published' } });
    for (const [level, size] of Object.entries({ easy: 5, medium: 5, hard: 90 })) {
      expect(pipeline[2]!.$facet[level]).toEqual([{ $match: { difficulty: level } }, { $sample: { size } }]);
    }
  });

  test('rejects invalid durations and incomplete batches', async () => {
    const { aggregate } = prepare(0, { ...groups, hard: groups.hard.slice(1) });
    expect((await post('start', { seconds: 15 })).status).toBe(400);
    expect(aggregate).not.toHaveBeenCalled();
    expect((await post('start', { seconds: 20 })).status).toBe(409);
  });

  for (const seconds of [10, 20, 30]) {
    test(`saves the ${seconds}s record and completions only once after preparation and play`, async () => {
      const { write, update, advance } = prepare();
      const { runId } = await (await post('start', { seconds })).json();
      const body = { runId, answers: [first, second] };
      advance(seconds * 1000 + 2999);
      expect((await post('finish', body)).status).toBe(400);
      advance(seconds * 1000 + 3000);
      for (let n = 0; n < 2; n++) {
        const res = await post('finish', body);
        expect(await res.json()).toEqual({ success: true, personal: true, solved: 2, best: 2, newRecord: true });
      }
      expect(write).toHaveBeenCalledTimes(1);
      expect(write.mock.calls[0]![0]).toHaveLength(2);
      expect(update).toHaveBeenCalledTimes(1);
      expect(update.mock.calls[0]![1]).toMatchObject({ $max: { [`timedRecords.s${seconds}`]: 2 } });
      expect(update.mock.calls[0]!.at(2)).toMatchObject({ projection: { timedRecords: 1 } });
    });
  }

  test('rejects a wrong line, late move, changed player and expired run', async () => {
    const { write, update, advance } = prepare();
    const { runId } = await (await post('start', { seconds: 10 })).json();
    advance(13500);
    for (const answers of [[second], [{ ...first, elapsedMs: 10000 }], [first, { ...second, elapsedMs: 50 }]]) {
      expect((await post('finish', { runId, answers })).status).toBe(400);
    }
    expect((await post('finish', { runId, answers: [first] }, '')).status).toBe(403);
    advance(60000);
    expect((await post('finish', { runId, answers: [first] })).status).toBe(400);
    expect(write).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  test('a zero score cannot lower an existing record', async () => {
    const { write, advance } = prepare(8);
    const { runId } = await (await post('start', { seconds: 20 })).json();
    advance(23100);
    const result = await (await post('finish', { runId, answers: [] })).json();
    expect(result).toEqual({ success: true, personal: true, solved: 0, best: 8, newRecord: false });
    expect(write).not.toHaveBeenCalled();
  });

  test('guests play without changing account records', async () => {
    const { write, update, advance } = prepare();
    const { runId } = await (await post('start', { seconds: 30 }, '')).json();
    advance(33200);
    const result = await (await post('finish', { runId, answers: [first] }, '')).json();
    expect(result).toEqual({ success: true, personal: false, solved: 1 });
    expect(write).toHaveBeenCalledTimes(1);
    expect(update).not.toHaveBeenCalled();
  });
});

const port = Number(process.env.GAME_PRIVACY_TEST_PORT);
test.skipIf(!port || process.env.WITHOUT_MONGO === 'true')('MongoDB keeps independent timed records and normal puzzle history', async () => {
  const name = 'chesson_test_' + new Types.ObjectId();
  await mongoose.connect(`mongodb://127.0.0.1:${port}/${name}`, { serverSelectionTimeoutMS: 2000 });
  try {
    await User.create({ _id: account, login: 'test', email: 'timed@example.invalid', password: 'test' });
    const puzzle = {
      sideToMove: 'white', sourcePly: 0, status: 'published',
      engineMeta: { name: 'test', moveTimeMs: 1, multiPv: 1, bestMoveScoreCp: 10000 },
      initialFEN: '6k1/5ppp/8/8/8/8/5PPP/4Q1K1 w - - 0 1',
      solution: [{ from: [4, 7], to: [4, 0], figure: { type: 'queen', color: 'white' },
        FEN: '4Q1k1/5ppp/8/8/8/8/5PPP/6K1 b - - 1 1' }],
    };
    await Puzzle.insertMany([...groups.easy, ...groups.medium, ...groups.hard].map(({ id, difficulty }) =>
      ({ ...puzzle, sourceGameId: id, difficulty })));
    const now = Date.now();
    const clock = spyOn(Date, 'now').mockReturnValue(now);
    for (const [seconds, count, best] of [[10, 11, 11], [10, 1, 11], [20, 2, 2], [30, 3, 3]] as const) {
      clock.mockReturnValue(now);
      const batch = await (await post('start', { seconds })).json();
      expect(new Set(batch.puzzles.map((p: { id: string }) => p.id)).size).toBe(100);
      clock.mockReturnValue(now + seconds * 1000 + 3100);
      const answers = Array.from({ length: count }, (_, i) => ({ clean: i !== 0, elapsedMs: 200 * i, moves: [[4, 7, 4, 0]] }));
      const result = await (await post('finish', { runId: batch.runId, answers })).json();
      expect(result.best).toBe(best);
    }
    const user = await User.findById(account).select('timedRecords').lean();
    expect(user?.timedRecords).toEqual({ s10: 11, s20: 2, s30: 3 });
    expect(await PuzzleCompletion.countDocuments({ userId: account })).toBe(17);
    expect(await PuzzleCompletion.countDocuments({ clean: false })).toBe(4);
    expect(await PuzzleCompletion.countDocuments({ difficulty: 'hard' })).toBe(1);
    await Puzzle.updateOne({ difficulty: 'hard' }, { $set: { isBlocked: true } });
    expect((await post('start', { seconds: 10 })).status).toBe(409);
  } finally {
    if (mongoose.connection.name === name) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});
