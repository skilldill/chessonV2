import type { ITournament } from '../models/Tournament';

const completedMatch = {
  status: 'completed',
  result: { $in: ['playerA', 'playerB', 'draw'] }
};

// Use the same definition in the overview counter and paginated list.
export const playedTournamentFilter = {
  status: 'finished',
  rounds: { $elemMatch: { matches: { $elemMatch: completedMatch } } }
};

export function adminTournamentSummary(tournament: Pick<ITournament,
  '_id' | 'title' | 'participants' | 'rounds' | 'roundsCount' | 'timeControl' | 'createdAt'>) {
  const matches = tournament.rounds.flatMap(round => round.matches);
  return {
    id: String(tournament._id),
    title: tournament.title,
    participantsCount: tournament.participants.length,
    roundsPlayed: tournament.rounds.length,
    roundsCount: tournament.roundsCount,
    gamesPlayed: matches.filter(match => match.status === 'completed' &&
      (match.result === 'playerA' || match.result === 'playerB' || match.result === 'draw')).length,
    timeControl: tournament.timeControl,
    createdAt: tournament.createdAt,
    // updatedAt can change after finishing, so derive the date from round/match results.
    finishedAt: [...tournament.rounds.map(round => round.endedAt), ...matches.map(match => match.endedAt)]
      .filter((date): date is Date => Boolean(date))
      .sort((left, right) => new Date(right).getTime() - new Date(left).getTime())[0] ?? null
  };
}

export function adminTournamentPagination(query: { page?: unknown; limit?: unknown }) {
  const positiveInteger = (value: unknown, fallback: number) => {
    const number = Number(value);
    return Number.isSafeInteger(number) && number > 0 ? number : fallback;
  };
  return {
    page: Math.min(positiveInteger(query.page, 1), 1_000_000),
    limit: Math.min(positiveInteger(query.limit, 20), 100)
  };
}
