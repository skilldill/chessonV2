import { expect, test } from 'bun:test';
import mongoose, { Types } from 'mongoose';
import { Game } from '../models/Game';
import { User } from '../models/User';
import { deleteUserAndAnonymizeGames, saveFinishedGame } from '../utils/gamePrivacy';

// GAME_PRIVACY_TEST_PORT=27017 bun test test/game-privacy.test.ts
// Use a disposable database on a local MongoDB, never the application's URI.
const port = Number(process.env.GAME_PRIVACY_TEST_PORT);
test.skipIf(!port)('account deletion removes only its side, including concurrent and late game saves', async () => {
  const dbName = 'chesson_test_' + new Types.ObjectId();
  await mongoose.connect(`mongodb://127.0.0.1:${port}/${dbName}`, { serverSelectionTimeoutMS: 2000 });
  try {
    const account = async (login: string) => {
      const userId = new Types.ObjectId();
      await User.create({ _id: userId, login, email: login + '@example.invalid', password: 'test' });
      return { userId, wuid: String(userId), wsClientId: login, userName: 'Same name', avatar: '7' };
    };
    const a = await account('former');
    const b = await account('opponent');
    const guest = { wuid: 'guest', userName: a.userName, avatar: a.avatar };
    const anonymous = { userName: 'Anonymous cat', avatar: '0' };
    const game = {
      initialFEN: 'initial', finalFEN: 'final', startedAt: new Date(), endedAt: new Date(),
      result: { resultType: 'resignation', winColor: 'white' },
      moveHistory: [{ FEN: 'final', from: [1, 0], to: [2, 0], figure: { color: 'white', type: 'pawn' } }],
      timer: { whiteTime: 90, blackTime: 80 }, vsBot: false,
    };
    const read = async (roomId: string) => {
      const saved = await Game.collection.findOne({ roomId });
      if (!saved) throw new Error(`Missing game ${roomId}`);
      return saved;
    };
    await Game.create([
      { ...game, roomId: 'old', whitePlayer: a, blackPlayer: b },
      { ...game, roomId: 'other', whitePlayer: b, blackPlayer: guest },
      { ...game, roomId: 'bot', vsBot: true, whitePlayer: { userName: 'Bot', avatar: '1' }, blackPlayer: a },
    ]);
    const old = await read('old'), other = await read('other'), bot = await read('bot');
    const live = (roomId: string) => new Game({ ...game, roomId, whitePlayer: b, blackPlayer: a });
    const [_, count] = await Promise.all([
      saveFinishedGame(live('during')),
      deleteUserAndAnonymizeGames(a.userId),
      saveFinishedGame(live('after')),
    ]);
    expect(count).toBe(3);
    expect(await read('old')).toEqual({ ...old, whitePlayer: anonymous });
    expect(await read('other')).toEqual(other);
    expect(await read('bot')).toEqual({ ...bot, blackPlayer: anonymous });
    for (const roomId of ['during', 'after']) {
      const saved = await read(roomId);
      expect(saved.whitePlayer).toEqual(b);
      expect(saved.blackPlayer).toEqual(anonymous);
    }
    expect(await User.exists({ _id: a.userId })).toBeNull();
    expect(await User.exists({ _id: b.userId })).toBeTruthy();
    expect(await deleteUserAndAnonymizeGames(a.userId)).toBeNull();
    expect(await Game.countDocuments({ 'whitePlayer.userId': b.userId })).toBe(3);
  } finally {
    if (mongoose.connection.name === dbName) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});
