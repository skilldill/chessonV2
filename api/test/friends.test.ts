import { expect, test } from 'bun:test';
import { Elysia } from 'elysia';
import mongoose, { Types } from 'mongoose';
import { User } from '../models/User';
import { FriendInvite, Friendship } from '../models/Friend';
import { PuzzleChallenge } from '../models/PuzzleChallenge';
import { Puzzle } from '../models/Puzzle';
import { markOnline, markOffline, registerFriends } from '../utils/friends';
import { getDailyFriendships, recordFriendship, registerFriendshipStats } from '../utils/friendshipStats';
import { deleteUserAndAnonymizeGames } from '../utils/gamePrivacy';

// Only use a fresh database on an explicitly selected local MongoDB.
const port = Number(process.env.GAME_PRIVACY_TEST_PORT);
test.skipIf(!port)('friendship, private invitations, home presence and account cleanup', async () => {
  const db = 'chesson_test_' + new Types.ObjectId();
  await mongoose.connect('mongodb://127.0.0.1:' + port + '/' + db, { serverSelectionTimeoutMS: 2000 });
  try {
    const accounts = await User.create(['alex','bella','other','bella@private'].map(login =>
      ({ login, email: login + '@example.invalid', password: 'test' })));
    const [a,b,c] = accounts.map(u => String(u._id));
    const app = new Elysia();
    registerFriendshipStats(app, headers => (headers as Record<string, string>)['x-test-admin'] === 'yes');
    const stats = (period = 'month', admin = true) => app.handle(new Request(
      'http://localhost/api/admin/stats/friendships/daily?period=' + period,
      { headers: { 'x-test-admin': admin ? 'yes' : 'no' } },
    ));
    const total = async () => {
      const response = await stats();
      expect(response.status).toBe(200);
      const { days } = await response.json() as { days: { count: number }[] };
      return days.reduce((sum, day) => sum + day.count, 0);
    };
    const connected = new Set<string>();
    const home = registerFriends(app, async ({ cookie }) =>
      cookie ? { userId: cookie, userName: 'Player', avatar: '0' } : null, {
        create: () => 'room',
        waiting: (target, sender) => target === 'room' && sender === a && connected.has(a) ? '5 + 2' : undefined,
        live: () => false,
        connectedPlayers: () => connected,
      });
    const call = async (id: string, path = '', body?: unknown, status = 200) => {
      const response = await app.handle(new Request('http://localhost/api/friends' + path, {
        method: body ? 'POST' : 'GET', headers: { cookie: id, 'content-type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      }));
      expect(response.status).toBe(status);
      return response.json();
    };
    const relation = (id: string, other: string, action: string, status = 200) =>
      call(id, '/relationship', { other, action }, status);
    const game = { to: b, kind: 'game', settings: { minutes: 5, increment: 2, hints: false } };
    expect((await stats('year', false)).status).toBe(401);
    expect((await stats('week')).status).toBe(400);
    await call('', '', undefined, 401);
    expect((await call(a, '/search?q=%40Bel')).people).toEqual([{ id: b, name: 'bella', login: 'bella', avatar: '0' }]);
    await relation(a, a, 'request', 400);
    await relation(a, b, 'request');
    await relation(b, a, 'request', 409);
    await relation(a, b, 'accept', 409);
    await call(a, '/invites', game, 403);
    markOnline(a);
    expect((await call(b, '?summary=1')).online).toBe(0);
    expect((await call(b)).people[0].status).toBe('incoming');
    await relation(b, a, 'decline');
    await relation(a, b, 'request');
    await relation(a, b, 'cancel');
    expect((await call(b)).people).toHaveLength(0);
    await relation(a, b, 'request');
    expect(await total()).toBe(0);
    await relation(b, a, 'accept');
    await relation(b, a, 'accept', 409);
    expect(await total()).toBe(1);
    expect((await call(b, '?summary=1')).online).toBe(1);
    markOffline(a);
    expect((await call(b, '?summary=1')).online).toBe(0);

    expect((await call(a, '/invites', game)).target).toBe('room');
    expect(home(b)).toBeUndefined();
    connected.add(a);
    const notice = home(b)!;
    expect(notice.details).toBe('5 + 2');
    expect((await call(b, '?summary=1')).online).toBe(1);
    await call(a, '/invites', { kind: 'game', target: 'room', to: b });
    expect((await call(b)).invites).toHaveLength(1);
    const path = '/invites/' + notice.id;
    await call(c, path, { accept: true }, 404);
    connected.add(b);
    expect(home(b)).toBeUndefined();
    connected.clear();
    await call(b, path, { accept: true }, 409);
    connected.add(a);
    expect((await call(b, path, { accept: true })).target).toBe('room');
    expect(home(b)).toBeUndefined();
    await call(b, path, { accept: true }, 404);

    const target = 'abcdefghijklmnop';
    const challenge = { kind: 'challenge', target, to: b };
    await call(a, '/invites', challenge, 404);
    const puzzleIds = Array.from({ length: 100 }, () => new Types.ObjectId());
    await PuzzleChallenge.create({ _id: target, seconds: 30, increment: 2, score: 11,
      puzzleIds, expiresAt: new Date(Date.now() + 60000) });
    await call(a, '/invites', challenge, 404);
    await Puzzle.collection.insertMany(puzzleIds.map((_id, sourcePly) =>
      ({ _id, sourceGameId: 'fixture', sourcePly, status: 'published' })));
    await call(a, '/invites', challenge);
    expect((await call(b)).invites[0].kind).toBe('challenge');
    await call(a, '/invites', game);
    await relation(b,a,'remove');
    expect(await total()).toBe(1);
    expect(home(b)).toBeUndefined();
    expect(await FriendInvite.countDocuments()).toBe(0);
    await relation(a,b,'request');
    await relation(b,a,'accept');
    await call(a, '/invites', game);
    await deleteUserAndAnonymizeGames(new Types.ObjectId(a));
    expect(home(b)).toBeUndefined();
    expect(await total()).toBe(2);
    expect(await Friendship.countDocuments()).toBe(0);
    expect(await FriendInvite.countDocuments()).toBe(0);
    await recordFriendship(new Date('2020-04-30T20:59:59Z'));
    await recordFriendship(new Date('2020-04-30T21:00:00Z'));
    const days = await getDailyFriendships('quarter', new Date('2020-05-02T12:00:00Z'));
    expect(days.slice(-3)).toEqual([
      { date: '2020-04-30', count: 1 }, { date: '2020-05-01', count: 1 }, { date: '2020-05-02', count: 0 },
    ]);
  } finally {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});
