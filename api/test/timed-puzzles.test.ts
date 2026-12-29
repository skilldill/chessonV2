import { afterEach, describe, expect, mock, spyOn, test } from 'bun:test';
import { Elysia } from 'elysia';
import mongoose, { Types } from 'mongoose';
import { Puzzle } from '../models/Puzzle';
import { PuzzleCompletion } from '../models/PuzzleCompletion';
import { PuzzleChallenge } from '../models/PuzzleChallenge';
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
  test('a challenge requires a server-issued result, not a score or run id', async () => {
    expect((await post('challenges', { score: 100, seconds: 30, runId: account })).status).toBe(400);
    expect((await post('challenges', { receipt: 'invalid' }, '')).status).toBe(400);
  });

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
    expect((await post('start', { seconds: 10, feedbackMs: 1000 })).status).toBe(400);
    for (const increment of [-1, 0.5, 4, 6, 11, '5']) {
      expect((await post('start', { seconds: 10, increment })).status).toBe(400);
    }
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

  for (const increment of [0, 1, 2, 3, 5, 10]) {
    test(`awards each solution exactly ${increment}s and checks its own deadline`, async () => {
      const { write, update, advance } = prepare(8);
      const batch = await (await post('start', { seconds: 10, increment })).json();
      expect(batch.increment).toBe(increment);
      const deadline = 10000 + increment * 1000;
      const answers = [first, { ...second, elapsedMs: deadline - 1 }];
      const body = { runId: batch.runId, answers };
      advance(13000 + 2 * increment * 1000 - 1);
      expect((await post('finish', body)).status).toBe(400);
      advance(13000 + 2 * increment * 1000);
      expect((await post('finish', { ...body, answers: [first, { ...second, elapsedMs: deadline }] })).status).toBe(400);
      expect(write).not.toHaveBeenCalled();
      const result = await (await post('finish', body)).json();
      expect(result.best).toBe(increment ? 2 : 8);
      expect(result.newRecord).toBe(increment > 0);
      const field = increment ? `s10i${increment}` : 's10';
      expect(update.mock.calls[0]![1]).toMatchObject({ $max: { [`timedRecords.${field}`]: 2 } });
      expect(write).toHaveBeenCalledTimes(1);
    });
  }

  for (const increment of [0, 2]) {
    test(`pauses the clock for feedback separately from the ${increment}s increment`, async () => {
      const { write, advance } = prepare();
      const { runId, feedbackMs } = await (await post('start', { seconds: 10, increment, feedbackMs: 500 })).json();
      expect(feedbackMs).toBe(500);
      const secondDeadline = 10500 + increment * 1000;
      const answers = [first, { ...second, elapsedMs: secondDeadline - 1 }];
      const end = 3000 + 10000 + 2 * (500 + increment * 1000);
      advance(end - 1);
      expect((await post('finish', { runId, answers })).status).toBe(400);
      advance(end);
      for (const elapsedMs of [first.elapsedMs + 499, secondDeadline]) {
        expect((await post('finish', { runId, answers: [first, { ...second, elapsedMs }] })).status).toBe(400);
      }
      expect(write).not.toHaveBeenCalled();
      expect((await post('finish', { runId, answers })).status).toBe(200);
      expect(write.mock.calls[0]![0]).toHaveLength(2);
    });
  }

  test('a long run finishes on the last puzzle without waiting for unused bonus time', async () => {
    const { advance, write } = prepare();
    const { runId } = await (await post('start', { seconds: 30, increment: 10 })).json();
    const answers = [...groups.easy, ...groups.medium, ...groups.hard].map((puzzle, index) => ({
      clean: true, elapsedMs: index * 10000 + 1000,
      moves: puzzle.solution.map(move => [...move.from, ...move.to]),
    }));
    advance(3000 + 991000);
    const result = await (await post('finish', { runId, answers })).json();
    expect(result.solved).toBe(100);
    expect(write.mock.calls[0]![0]).toHaveLength(100);
  });

  test('finish cannot change the increment or claim time without a correct answer', async () => {
    const { advance, write } = prepare();
    const { runId } = await (await post('start', { seconds: 10, increment: 2 })).json();
    advance(18000);
    for (const answers of [[{ ...first, elapsedMs: 10000 }], [first, { ...second, elapsedMs: 12500 }], [second]]) {
      expect((await post('finish', { runId, answers, increment: 10 })).status).toBe(400);
    }
    advance(28001);
    expect((await post('finish', { runId, answers: [] })).status).toBe(400);
    expect(write).not.toHaveBeenCalled();
  });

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
const mongoTest = test.skipIf(!port || process.env.WITHOUT_MONGO === 'true');
async function withPuzzles(check: () => Promise<void>) {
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
    await check();
  } finally {
    if (mongoose.connection.name === name) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
}

mongoTest('MongoDB keeps independent timed records and normal puzzle history', () =>
  withPuzzles(async () => {
    const now = Date.now();
    const clock = spyOn(Date, 'now').mockReturnValue(now);
    for (const [seconds, increment, count, best] of [
      [10, 0, 11, 11], [10, 0, 1, 11], [20, 0, 2, 2], [30, 0, 3, 3],
      [10, 3, 4, 4], [10, 3, 2, 4], [10, 10, 1, 1],
    ] as const) {
      clock.mockReturnValue(now);
      const batch = await (await post('start', { seconds, increment })).json();
      expect(new Set(batch.puzzles.map((p: { id: string }) => p.id)).size).toBe(100);
      clock.mockReturnValue(now + (seconds + count * increment) * 1000 + 3100);
      const answers = Array.from({ length: count }, (_, i) => ({ clean: i !== 0, elapsedMs: 200 * i, moves: [[4, 7, 4, 0]] }));
      const result = await (await post('finish', { runId: batch.runId, answers })).json();
      expect(result.best).toBe(best);
    }
    const user = await User.findById(account).select('timedRecords').lean();
    expect(user?.timedRecords).toEqual({ s10: 11, s20: 2, s30: 3, s10i3: 4, s10i10: 1 });
    expect(await PuzzleCompletion.countDocuments({ userId: account })).toBe(24);
    expect(await PuzzleCompletion.countDocuments({ clean: false })).toBe(7);
    expect(await PuzzleCompletion.countDocuments({ difficulty: 'hard' })).toBe(1);
    await Puzzle.updateOne({ difficulty: 'hard' }, { $set: { isBlocked: true } });
    expect((await post('start', { seconds: 10 })).status).toBe(409);
  }));

mongoTest('a verified challenge replays the original batch and expires in 30 days', () =>
  withPuzzles(async () => {
    const now = Date.now();
    const clock = spyOn(Date, 'now').mockReturnValue(now);
    // A guest may share a verified run even after spending time on the last board.
    clock.mockReturnValue(now);
    const settings = { seconds: 10, increment: 2, feedbackMs: 500 };
    const original = await (await post('start', settings, '')).json();
    clock.mockReturnValue(now + 15500);
    const body = { runId: original.runId, answers: [{ clean: true, elapsedMs: 500, moves: [[4, 7, 4, 0]] }] };
    const { receipt } = await (await post('finish', body, '')).json();
    expect(typeof receipt).toBe('string');
    expect((await (await post('finish', body, '')).json()).receipt).toBe(receipt);
    expect(await PuzzleChallenge.countDocuments()).toBe(0);
    const created = now + 90000;
    clock.mockReturnValue(created);
    expect((await post('challenges', { receipt, score: 99, increment: 10 }, '')).status).toBe(400);
    const share = async () => {
      const response = await post('challenges', { receipt }, '');
      expect(response.status).toBe(200);
      return response.json();
    };
    const link = await share();
    expect(link.id).toMatch(/^[a-zA-Z0-9_-]{16}$/);
    const expires = created + 30 * 86400000;
    expect(Date.parse(link.expiresAt)).toBe(expires);
    clock.mockReturnValue(created + 1000);
    expect(await share()).toEqual(link);
    expect(await PuzzleChallenge.countDocuments()).toBe(1);
    const stored = await PuzzleChallenge.findById(link.id).lean();
    expect(Object.keys(stored!).sort()).toEqual(['_id', 'expiresAt', 'increment', 'puzzleIds', 'score', 'seconds']);
    expect(stored!.puzzleIds.map(String)).toEqual(original.puzzles.map((p: { id: string }) => p.id));
    await PuzzleChallenge.init();
    const indexes = await PuzzleChallenge.collection.indexes();
    expect(indexes.some(i => i.key.expiresAt === 1 && i.expireAfterSeconds === 0)).toBe(true);
    const view = () => app.handle(new Request('http://localhost/api/puzzles/timed/challenges/' + link.id));
    const preview = (path: string, method = 'GET') => app.handle(
      new Request(`http://localhost/api/puzzles/timed/challenges/${link.id}/${path}`, { method }),
    );
    const head = await (await preview('meta?score=88&increment=10')).text();
    expect(head).toContain('1 шахматную задачу');
    expect(head).toContain('за каждое решение +2 секунды');
    expect(head).toContain(`https://game.chesson.me/api/api/puzzles/timed/challenges/${link.id}/preview.png`);
    expect(head).not.toContain(stored!.puzzleIds[0]!.toString());
    const english = await (await preview('meta?lang=en')).text();
    expect(english).toContain('1 chess puzzle.');
    expect(english).toContain('preview.png?lang=en');
    const png = await preview('preview.png');
    expect(png.headers.get('content-type')).toBe('image/png');
    expect(png.headers.get('cache-control')).toBe('public, max-age=2591999');
    const bytes = Buffer.from(await png.arrayBuffer());
    expect(bytes.toString('hex', 0, 8)).toBe('89504e470d0a1a0a');
    expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([1200, 630]);
    const probe = await preview('preview.png', 'HEAD');
    expect(probe.headers.get('content-length')).toBe(String(bytes.length));
    expect(await probe.text()).toBe('');
    expect(await (await view()).json()).toEqual({
      success: true, score: 1, seconds: 10, increment: 2, expiresAt: link.expiresAt,
    });
    const challenge = { ...settings, challengeId: link.id };
    for (const change of [{ seconds: 20 }, { increment: 1 }, { feedbackMs: undefined }]) {
      expect((await post('start', { ...challenge, ...change })).status).toBe(409);
    }
    for (const player of ['', account]) {
      const replay = await (await post('start', challenge, player)).json();
      expect(replay.runId).not.toBe(original.runId);
      expect(replay.puzzles).toEqual(original.puzzles);
    }
    clock.mockReturnValue(expires - 1);
    expect((await view()).status).toBe(200);
    clock.mockReturnValue(expires);
    expect((await view()).status).toBe(404);
    expect((await preview('preview.png')).status).toBe(404);
    expect(await (await preview('meta')).text()).not.toContain('og:image');
    expect((await post('start', challenge)).status).toBe(409);
    clock.mockReturnValue(created + 2000);
    await Puzzle.updateOne({ difficulty: 'hard' }, { $set: { isBlocked: true } });
    expect((await view()).status).toBe(404);
    expect((await preview('preview.png')).status).toBe(404);
    expect(await (await preview('meta')).text()).toContain('Вызов недоступен');
    expect((await post('start', challenge)).status).toBe(409);
    expect((await post('challenges', { receipt }, '')).status).toBe(409);
  }));
