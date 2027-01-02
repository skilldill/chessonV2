import { t, type Elysia } from 'elysia';
import { validateFen } from 'chess.js';
import { FriendInvite, Friendship } from '../models/Friend';
import { User } from '../models/User';
import { Game } from '../models/Game';
import { Tournament } from '../models/Tournament';
import { recordFriendship } from './friendshipStats';
import { publicChallenge } from './puzzleChallenges';

type Account = { userId: string; userName: string; avatar: string };
type Settings = { minutes: number; increment: number; hints: boolean; fen?: string };
type Rooms = {
  create: (config: Settings) => string;
  waiting: (target: string, sender: string) => string | undefined;
  live: (target: string) => boolean;
  connectedPlayers: () => Set<string>;
};
type Notice = { id: string; from: string; name: string; target: string; details: string; expires: number };
const notices = new Map<string, Map<string, Notice>>();
const seen = new Map<string, number>();
const limits = new Map<string, { until: number; count: number }>();
const minute = 60_000;
const day = 1440 * minute;
const pair = (a: string, b: string) => [a,b].sort().join(':');
const isId = (id: string) => /^[a-f0-9]{24}$/.test(id);
const present = (id: string) => (seen.get(id) ?? 0) > Date.now();
export function markOnline(id: string) { seen.set(id, Date.now() + 90_000); }
export function markOffline(id: string) { seen.delete(id); }

function forget(id: string, other?: string) {
  if (other) {
    notices.get(id)?.delete(other);
    notices.get(other)?.delete(id);
  } else {
    notices.delete(id);
    for (const queue of notices.values()) queue.delete(id);
    markOffline(id);
  }
}

export async function removeSocialData(id: string) {
  const filter = { $or: [{ from: id }, { to: id }] };
  await Promise.all([Friendship.deleteMany(filter), FriendInvite.deleteMany(filter)]);
  forget(id);
}

export function pruneFriends() {
  const now = Date.now();
  for (const [id, until] of seen) if (until <= now) seen.delete(id);
  for (const [id, limit] of limits) if (limit.until <= now) limits.delete(id);
  for (const [id, queue] of notices) {
    for (const [sender, notice] of queue) if (notice.expires <= now) queue.delete(sender);
    if (!queue.size) notices.delete(id);
  }
}

function allowed(id: string) {
  const now = Date.now();
  const limit = limits.get(id);
  if (!limit || limit.until <= now) {
    limits.set(id, { until: now + minute, count: 1 });
    return true;
  }
  return ++limit.count <= 40;
}

function person(row: { _id: unknown; name?: string; login: string; avatar?: string }) {
  const login = row.login.includes('@') ? '' : row.login;
  const name = row.name && !row.name.includes('@') ? row.name : login;
  return { id: String(row._id), name: name || 'Chess player', login, avatar: row.avatar || '0' };
}

export function registerFriends(app: Elysia, auth: (headers: { cookie?: string }) => Promise<Account | null>, rooms: Rooms) {
  const fail = (set: { status?: number | string }, status: number, error = 'unavailable') => {
    set.status = status;
    return { success: false, error };
  };
  const fields = 'login name avatar';
  const active = { isBlocked: { $ne: true } };
  const friends = (a: string, b: string) => Friendship.exists({ _id: pair(a,b), accepted: true });

  app.get('/api/friends', async ({ headers, query, set }) => {
    set.headers['Cache-Control'] = 'private, no-store';
    const me = await auth(headers);
    if (!me) return fail(set, 401);
    const id = me.userId;
    const summary = query.summary === '1';
    const picker = query.picker === '1';
    const edges = await Friendship.find({
      $or: [{ from: id }, { to: id }], ...(summary || picker ? { accepted: true } : {}),
    }).select('from to accepted').lean();
    const ids = edges.map(e => e.to === id ? e.from : e.to);
    let connected: Set<string> | undefined;
    const onlineNow = (other: string) => present(other) || (connected ??= rooms.connectedPlayers()).has(other);
    if (summary) {
      const current = ids.filter(onlineNow);
      const online = current.length ? await User.countDocuments({ ...active, _id: { $in: current } }) : 0;
      return { success: true, online };
    }
    const users = await User.find({ ...active, _id: { $in: ids } }).select(fields).lean();
    const byId = new Map(users.map(u => [String(u._id), person(u)]));
    const people = edges.flatMap(edge => {
      const other = edge.from === id ? edge.to : edge.from;
      const user = byId.get(other);
      if (!user) return [];
      const status = edge.accepted ? 'friend' : edge.to === id ? 'incoming' : 'outgoing';
      return [{ ...user, status, online: edge.accepted && onlineNow(other) }];
    });
    const online = people.filter(p => p.online).length;
    if (picker) return { success: true, people };
    const accepted = people.filter(p => p.status === 'friend').map(p => p.id);
    const rows = await FriendInvite.find({ to: id, from: { $in: accepted }, expiresAt: { $gt: new Date() } })
      .sort({ createdAt: -1 }).lean();
    const invites = rows.filter(r => r.kind === 'game' ? rooms.waiting(r.target, r.from)
      : r.kind !== 'watch' || rooms.live(r.target)).map(r => ({
        id: String(r._id), from: r.from, kind: r.kind, details: r.details, createdAt: r.createdAt,
      }));
    return { success: true, people, online, invites };
  });

  app.get('/api/friends/search', async ({ headers, query, set }) => {
    set.headers['Cache-Control'] = 'private, no-store';
    const me = await auth(headers);
    if (!me) return fail(set, 401);
    if (!allowed(me.userId)) return fail(set, 429);
    const login = query.q?.trim().toLowerCase().replace(/^@/, '') || '';
    if (login.length < 3 || login.length > 20 || login.includes('@')) return fail(set, 400);
    const prefix = login.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const users = await User.find({ ...active, _id: { $ne: me.userId }, login: { $regex: '^' + prefix, $not: /@/ } })
      .select(fields).sort({ login: 1 }).limit(12).lean();
    return { success: true, people: users.map(person) };
  }, { query: t.Object({ q: t.String({ maxLength: 50 }) }) });

  app.post('/api/friends/relationship', async ({ headers, body, set }) => {
    const me = await auth(headers);
    if (!me) return fail(set, 401);
    const id = me.userId;
    const { other, action } = body;
    if (id === other || !isId(other)) return fail(set, 400);
    if (!allowed(id)) return fail(set, 429);
    const key = pair(id, other);
    if (action === 'request' || action === 'accept') {
      if (!await User.exists({ ...active, _id: other })) return fail(set, 404);
    }
    if (action === 'request') {
      try {
        await Friendship.create({ _id: key, from: id, to: other });
      } catch (e) {
        if ((e as { code?: number }).code === 11000) return fail(set, 409);
        throw e;
      }
    } else if (action === 'accept') {
      const result = await Friendship.updateOne({ _id: key, to: id, accepted: false }, { $set: { accepted: true } });
      if (!result.modifiedCount) return fail(set, 409);
      // The relationship is already accepted, even if analytics is unavailable.
      await recordFriendship().catch(error => console.error('Friendship stats write error:', error));
    } else if (action === 'remove') {
      await Friendship.deleteOne({ _id: key, accepted: true });
      forget(id, other);
      await FriendInvite.deleteMany({ $or: [{ from: id, to: other }, { from: other, to: id }] });
    } else {
      await Friendship.deleteOne({ _id: key, accepted: false, ...(action === 'cancel' ? { from: id } : { to: id }) });
    }
    return { success: true };
  }, { body: t.Object({
    other: t.String(), action: t.Union(['request','accept','decline','cancel','remove'].map(a => t.Literal(a))),
  }) });

  app.post('/api/friends/invites', async ({ headers, body, set }) => {
    const me = await auth(headers);
    if (!me) return fail(set, 401);
    const from = me.userId;
    const { to, kind, settings } = body;
    if (!isId(to) || to === from) return fail(set, 400);
    if (!allowed(from)) return fail(set, 429);
    if (!await friends(from,to) || !await User.exists({ _id: to, ...active })) return fail(set, 403);
    let target = body.target ?? '';
    let details = '';
    let expiresAt = new Date(Date.now() + 30 * day);
    if (kind === 'game' && settings) {
      if (settings.fen && !validateFen(settings.fen).ok) return fail(set, 400);
      target = rooms.create(settings);
      details = settings.minutes + ' + ' + settings.increment;
    } else {
      if (!/^[a-zA-Z0-9_-]{1,80}$/.test(target)) return fail(set, 400);
      if (kind === 'game') {
        details = rooms.waiting(target, from) || '';
        if (!details) return fail(set, 409);
      } else if (kind === 'challenge') {
        const challenge = await publicChallenge(target);
        if (!challenge) return fail(set, 404);
        expiresAt = challenge.expiresAt;
        details = challenge.score + ' · ' + challenge.seconds + ' + ' + challenge.increment;
      } else if (kind === 'watch') {
        if (!rooms.live(target)) return fail(set, 409);
        expiresAt = new Date(Date.now() + day);
      } else if (kind === 'analysis') {
        if (!await Game.exists({ roomId: target })) return fail(set, 404);
      } else if (!isId(target) || !await Tournament.exists({ _id: target })) return fail(set, 404);
    }
    if (kind === 'game') expiresAt = new Date(Date.now() + 15 * minute);
    const invite = await FriendInvite.findOneAndUpdate({ from, to, kind, target },
      { $set: { details, expiresAt } }, { upsert: true, new: true });
    if (kind === 'game') {
      const queue = notices.get(to) ?? new Map<string, Notice>();
      queue.set(from, { id: String(invite._id), from, name: me.userName.includes('@') ? 'Chess player' : me.userName, target, details, expires: +expiresAt });
      notices.set(to, queue);
    }
    return { success: true, target };
  }, { body: t.Object({
    to: t.String(), kind: t.Union(['game','watch','challenge','analysis','tournament','broadcast'].map(k => t.Literal(k))),
    target: t.Optional(t.String({ maxLength: 80 })),
    settings: t.Optional(t.Object({
      minutes: t.Integer({ minimum: 1, maximum: 120 }), increment: t.Integer({ minimum: 0, maximum: 120 }),
      hints: t.Boolean(), fen: t.Optional(t.String({ maxLength: 120 })),
    })),
  }) });

  app.post('/api/friends/invites/:id', async ({ headers, params, body, set }) => {
    const me = await auth(headers);
    if (!me) return fail(set, 401);
    if (!isId(params.id)) return fail(set, 400);
    const invite = await FriendInvite.findOne({ _id: params.id, to: me.userId, expiresAt: { $gt: new Date() } }).lean();
    if (!invite) return fail(set, 404);
    const { from, to, target, kind } = invite;
    if (body.accept) {
      if (!await friends(from,to) || !await User.exists({ ...active, _id: from })) return fail(set, 403);
      if (kind === 'game' && !rooms.waiting(target, from)) return fail(set, 409);
      if (kind === 'watch' && !rooms.live(target)) return fail(set, 409);
      if (kind === 'challenge' && !await publicChallenge(target)) return fail(set, 409);
    }
    const removed = await FriendInvite.deleteOne({ _id: params.id, to });
    if (!removed.deletedCount) return fail(set, 409);
    const queue = notices.get(to);
    if (queue?.get(from)?.id === params.id) queue.delete(from);
    return { success: true, kind, target };
  }, { body: t.Object({ accept: t.Boolean() }) });

  // Piggyback on the existing home queue response. No database polling or socket per friend.
  return (id: string) => {
    const queue = notices.get(id);
    if (!queue?.size || rooms.connectedPlayers().has(id)) return;
    for (const notice of queue.values()) {
      if (notice.expires > Date.now() && rooms.waiting(notice.target, notice.from)) {
        return { id: notice.id, name: notice.name, details: notice.details };
      }
    }
  };
}
