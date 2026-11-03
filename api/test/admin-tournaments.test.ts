import { describe, expect, it } from 'bun:test';
import sift from 'sift';
import { adminTournamentPagination, adminTournamentSummary, playedTournamentFilter } from '../utils/adminTournaments';

describe('played online tournaments', () => {
  const qualifies = sift(playedTournamentFilter);
  it('excludes empty, ongoing and bye/absent-only tournaments', () => {
    const tournament = (status: string, matches: object[]) => ({ status, rounds: [{ matches }] });
    expect(qualifies(tournament('finished', []))).toBe(false);
    expect(qualifies(tournament('running', [{ status: 'completed', result: 'draw' }]))).toBe(false);
    expect(qualifies(tournament('setup', []))).toBe(false);
    expect(qualifies(tournament('scheduled', []))).toBe(false);
    expect(qualifies(tournament('finished', [{ status: 'completed', result: 'bye' }, { status: 'completed', result: 'absent' }]))).toBe(false);
    // Completion and a played result must belong to the same match.
    expect(qualifies(tournament('finished', [{ status: 'completed', result: 'bye' }, { status: 'active', result: 'draw' }]))).toBe(false);
    for (const result of ['playerA', 'playerB', 'draw']) {
      expect(qualifies(tournament('finished', [{ status: 'completed', result }]))).toBe(true);
    }
    expect(qualifies({ status: 'finished', rounds: [{ matches: [] }, { matches: [{ status: 'completed', result: 'draw' }] }] })).toBe(true);
  });

  it('summarizes games and finish date without exposing participant details', () => {
    const summary = adminTournamentSummary({
      _id: 'tournament-id', title: 'Weekly chess',
      participants: [{ id: 'a', nickname: 'Private name' }, { id: 'b' }],
      roundsCount: 3, timeControl: { timeMinutes: 5, incrementSeconds: 2 },
      createdAt: new Date('2026-11-01T10:00:00Z'),
      rounds: [{ matches: [
        { status: 'completed', result: 'draw', endedAt: new Date('2026-11-01T11:00:00Z') },
        { status: 'completed', result: 'bye' },
        { status: 'completed', result: 'absent' },
        { status: 'active' }
      ], endedAt: new Date('2026-11-01T11:01:00Z') }]
    } as unknown as Parameters<typeof adminTournamentSummary>[0]);
    expect(summary.gamesPlayed).toBe(1);
    expect(summary.participantsCount).toBe(2);
    expect(summary.roundsPlayed).toBe(1);
    expect(summary.roundsCount).toBe(3);
    expect(summary.finishedAt).toEqual(new Date('2026-11-01T11:01:00Z'));
    expect(summary.id).toBe('tournament-id');
    expect(JSON.stringify(summary)).not.toContain('Private name');
  });

  it('bounds pagination and rejects malformed values', () => {
    expect(adminTournamentPagination({})).toEqual({ page: 1, limit: 20 });
    expect(adminTournamentPagination({ page: '2', limit: '50' })).toEqual({ page: 2, limit: 50 });
    for (const value of ['NaN', 'Infinity', '-1', '1.5', '0']) {
      expect(adminTournamentPagination({ page: value, limit: value })).toEqual({ page: 1, limit: 20 });
    }
    expect(adminTournamentPagination({ page: '9999999', limit: '1000' })).toEqual({ page: 1_000_000, limit: 100 });
  });
});
