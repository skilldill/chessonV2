import { describe, expect, test } from 'bun:test';
import { Types } from 'mongoose';
import { gameFinish, gameStats, localDays, puzzleStats, recentPuzzleDays } from '../utils/profileStats';
import type { IGame } from '../models/Game';

const user = new Types.ObjectId();
const days = localDays('Europe/Moscow', new Date('2026-03-15T08:00:00Z'));
function game(date: string, side: 'white' | 'black', result: 'win' | 'loss' | 'draw', bot?: boolean) {
  const end = new Date(date);
  return {
    endedAt: end, startedAt: new Date(end.getTime() - 150000),
    roomId: date, whitePlayer: { userId: side === 'white' ? user : undefined, userName: 'Player', avatar: '0' },
    timer: { initialWhiteTime: 300, initialBlackTime: 600, whiteTime: 200, blackTime: 300, whiteIncrement: 3 },
    vsBot: bot, result: {
      resultType: result === 'draw' ? 'pat' : 'mat',
      winColor: result === 'draw' ? undefined : result === 'win' ? side : side === 'white' ? 'black' : 'white',
    },
  } satisfies Pick<IGame, 'endedAt'|'startedAt'|'roomId'|'whitePlayer'|'timer'|'vsBot'|'result'>;
}

describe('profile', () => {
  test('local midnight, year boundary, draws, streaks and unknown opponents', () => {
    const stats = gameStats([
      game('2025-03-15T20:59Z','white','win',true),
      game('2025-03-15T21:00Z','white','loss'),
      game('2026-03-12T20:59Z','white','win',false),
      game('2026-03-12T21:00Z','black','win',true),
      game('2026-03-13T04:00Z','black','draw',true),
      game('2026-03-14T05:30Z','white','win',false),
    ], user.toString(), days, new Map([['2026-03-12T21:00Z',{white:50,black:86}]]));
    expect(stats.all).toMatchObject({
      games: 5, wins: 3, draws: 1, activeDays: 4, activeLast30: 3, record: 3, streak: 3,
      white: { games: 3, wins: 2 }, winRecord: 2, durationMs: 750000, favorite: '5+3',
      analyzed: 1, accuracySum: 86,
    });
    expect(stats.bot).toMatchObject({games: 2, streak: 0, draws: 1, favorite: '10+0'});
    expect(stats.human).toMatchObject({games: 2, streak: 1, winRecord: 2, mates: 2});
    expect(stats.all.activity['2026-03-13']).toBe(2);
  });
  test('clock expiry, resignation and two queens elimination have distinct semantics', () => {
    const row = game('2026-03-15T04:00Z', 'black', 'win', false);
    const result = { winColor: 'black', resultType: 'resignation' } as const;
    expect(gameFinish({ result: { ...result, reason: 'leave' } })).toBe('resignation');
    expect(gameFinish({ result: { ...result, reason: 'disconnect' } })).toBe('disconnect');
    expect(gameFinish({ result: { resultType: 'draw', reason: 'disconnect' } })).toBe('draw');
    const stats = gameStats([
      { ...row, result, timer: { ...row.timer, whiteTime: -1 } },
      { ...row, result },
      { ...row, gameMode: 'twoQueens' },
      row,
    ], user.toString(), days);
    expect(stats.all).toMatchObject({ wins: 4, winRecord: 4, timeouts: 1, resignations: 1, mates: 1 });
  });
  test('streak crosses daylight saving, missing data stays empty', () => {
    const time = localDays('America/New_York',new Date('2026-03-09T05:00Z'));
    const stats = gameStats(['2026-03-08T04:30Z','2026-03-09T03:30Z','2026-03-09T04:30Z'].map(t => game(t,'black','draw')),user.toString(),time);
    expect(stats.all.streak).toBe(3);
    expect(stats.human.streak).toBe(0);
    expect(stats.bot.games).toBe(0);
  });
  test('home streak includes all consecutive local days, stopping at a gap', async () => {
    const now = localDays('Europe/Moscow', new Date('2027-01-03T08:00:00Z'));
    async function* rows() {
      yield { solvedAt: new Date('2027-01-02T18:00Z') };
      for (let i = 0; i < 21; i++) {
        yield { solvedAt: new Date(Date.parse('2027-01-01T22:00Z') - i * 86400000) };
      }
      yield { solvedAt: new Date('2026-12-10T12:00Z') };
      throw new Error('Older history should not be read');
    }
    const activity = await recentPuzzleDays(rows(), now);
    expect(Object.keys(activity)).toHaveLength(21);
    expect(activity['2027-01-02']).toEqual({ total: 2 });
    expect(activity['2026-12-10']).toBeUndefined();
  });

  test('puzzle totals, streak and 30-result window are independent', () => {
    const stats = puzzleStats(Array.from({length:31},(_,i)=>({
      difficulty: i<10?'easy':'hard', solvedAt: new Date(i?'2026-03-15':'2024-01-01'), clean:i!==1,
    })),days);
    expect(stats.total).toBe(31);
    expect(stats.clean).toBe(30);
    expect(stats.record).toBe(29);
    expect(stats.recent.length).toBe(30);
    expect(stats.recent[0]).toBe(false);
    expect(stats.levels.easy).toEqual({total:10,clean:9});
    expect(stats.activity).toEqual({'2026-03-15':{total:30,clean:29}});
  });
});
