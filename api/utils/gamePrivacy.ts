import { removeSocialData } from './friends';
import type { HydratedDocument, Types } from 'mongoose';
import { Game, type IGame } from '../models/Game';
import { User } from '../models/User';

const anonymousPlayer = { userName: 'Anonymous cat', avatar: '0' };
const sides = ['whitePlayer', 'blackPlayer'] as const;

// The API owns the live rooms. Queue only concurrent writes for the same
// accounts so a room cannot save an old identity during account deletion.
const pending = new Map<string, Promise<void>>();

async function withPlayers<T>(ids: string[], write: () => Promise<T>): Promise<T> {
  if (!ids.length) return write();
  const result = Promise.all(ids.map(id => pending.get(id))).then(write);
  const done = result.then(() => {}, () => {});
  for (const id of ids) pending.set(id, done);
  try {
    return await result;
  } finally {
    for (const id of ids) {
      if (pending.get(id) === done) pending.delete(id);
    }
  }
}

export async function saveFinishedGame(game: HydratedDocument<IGame>) {
  const ids = sides.flatMap(side => game[side]?.userId ? [game[side].userId.toString()] : []);
  await withPlayers(ids, async () => {
    if (ids.length) {
      // The room or its authentication token may outlive the account.
      const users = await User.find({ _id: { $in: ids } }).select('_id').lean();
      const existing = new Set(users.map(user => String(user._id)));
      for (const side of sides) {
        const id = game[side]?.userId;
        if (id && !existing.has(id.toString())) game.set(side, anonymousPlayer);
      }
    }
    await game.save();
  });
}

export async function deleteUserAndAnonymizeGames(id: Types.ObjectId) {
  return withPlayers([id.toString()], async () => {
    if (!await User.exists({ _id: id })) return null;

    // Match only the account ID. Guest IDs and display names are not proof
    // of ownership. Replacing the whole side also removes wuid and wsClientId.
    const { modifiedCount } = await Game.updateMany(
      { $or: [{ 'whitePlayer.userId': id }, { 'blackPlayer.userId': id }] },
      [{ $set: {
        whitePlayer: { $cond: [{ $eq: ['$whitePlayer.userId', id] }, anonymousPlayer, '$whitePlayer'] },
        blackPlayer: { $cond: [{ $eq: ['$blackPlayer.userId', id] }, anonymousPlayer, '$blackPlayer'] },
      } }],
      { timestamps: false },
    );
    // Keep the account available for a retry if the history update fails.
    await removeSocialData(String(id));
    await User.deleteOne({ _id: id });
    return modifiedCount;
  });
}
