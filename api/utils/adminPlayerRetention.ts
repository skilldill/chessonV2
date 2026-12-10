import { Game } from '../models/Game';

const cohortCount = 12;
const retentionDays = 7;
const dayMs = 24 * 60 * 60 * 1000;
const moscowOffsetMs = 3 * 60 * 60 * 1000;
const timezone = 'Europe/Moscow';

export async function getWeeklyPlayerRetention(now = new Date()) {
  const thisMonday = new Date(now.getTime() + moscowOffsetMs);
  thisMonday.setUTCHours(0, 0, 0, 0);
  thisMonday.setUTCDate(thisMonday.getUTCDate() - (thisMonday.getUTCDay() + 6) % 7);

  // Only include weeks for which even Sunday's new players had seven whole days to return.
  const observationEnd = thisMonday.getTime() - moscowOffsetMs;
  const cohortEnd = observationEnd - retentionDays * dayMs;
  const cohortStart = cohortEnd - cohortCount * 7 * dayMs;
  const start = new Date(cohortStart);

  const counts = await Game.aggregate<{ _id: string; players: number; returned: number }>([
    { $match: { endedAt: { $lt: new Date(observationEnd) }, 'result.resultType': { $exists: true } } },
    {
      $project: {
        endedAt: 1,
        // Account IDs are ObjectIds and browser IDs are strings, so their identities stay distinct.
        players: [
          { $ifNull: ['$whitePlayer.userId', '$whitePlayer.wsClientId'] },
          { $ifNull: ['$blackPlayer.userId', '$blackPlayer.wsClientId'] }
        ]
      }
    },
    { $unwind: '$players' },
    { $match: { players: { $ne: null } } },
    {
      $group: {
        _id: '$players',
        // Scan prior results to distinguish new players from existing ones.
        firstGame: { $min: '$endedAt' },
        activeDays: {
          $addToSet: {
            $cond: [
              { $gte: ['$endedAt', start] },
              { $dateTrunc: { date: '$endedAt', unit: 'day', timezone } },
              null
            ]
          }
        }
      }
    },
    { $match: { firstGame: { $gte: start, $lt: new Date(cohortEnd) } } },
    { $set: { firstDay: { $dateTrunc: { date: '$firstGame', unit: 'day', timezone } } } },
    {
      $set: {
        returned: {
          $anyElementTrue: [{
            $map: {
              input: '$activeDays',
              as: 'day',
              in: {
                $and: [
                  { $gt: ['$$day', '$firstDay'] },
                  { $lte: ['$$day', { $dateAdd: { startDate: '$firstDay', unit: 'day', amount: retentionDays, timezone } }] }
                ]
              }
            }
          }]
        }
      }
    },
    {
      $group: {
        _id: {
          $dateToString: {
            date: { $dateTrunc: { date: '$firstDay', unit: 'week', startOfWeek: 'monday', timezone } },
            format: '%Y-%m-%d',
            timezone
          }
        },
        players: { $sum: 1 },
        returned: { $sum: { $cond: ['$returned', 1, 0] } }
      }
    }
  ]).allowDiskUse(true);

  const countsByWeek = new Map(counts.map(row => [row._id, row]));
  return Array.from({ length: cohortCount }, (_, index) => {
    const week = new Date(cohortStart + index * 7 * dayMs + moscowOffsetMs).toISOString().slice(0, 10);
    const counts = countsByWeek.get(week);
    return { week, players: counts?.players ?? 0, returned: counts?.returned ?? 0 };
  });
}
