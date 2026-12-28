import { randomUUID } from 'node:crypto';
import { type Elysia, t } from 'elysia';
import { Puzzle, type IPuzzle } from '../models/Puzzle';
import { PuzzleCompletion } from '../models/PuzzleCompletion';
import { User } from '../models/User';
import { challengeId, findChallenge, registerPuzzleChallenges, signPuzzleResult } from './puzzleChallenges';

const PREPARATION_MS = 3000;
const DELIVERY_GRACE_MS = 15000;
const levels = ['easy', 'medium', 'hard'] as const;
const sizes = { easy: 5, medium: 5, hard: 90 };
type PuzzleDifficulty = IPuzzle['difficulty'];
type Duration = 10 | 20 | 30;
type Position = Pick<IPuzzle, 'solution' | 'initialFEN' | 'sideToMove' | 'difficulty'> & { id: string };
type Answer = { moves: number[][]; clean: boolean; elapsedMs: number };
type Expected = { id: string; difficulty: PuzzleDifficulty; moves: number[][] };
type Result = { success: true; personal: boolean; solved: number; best?: number; newRecord?: boolean; receipt?: string };
type Run = {
  userId?: string;
  seconds: Duration;
  increment: number;
  feedbackMs: number;
  startsAt: number;
  expected: Expected[];
  expiry?: ReturnType<typeof setTimeout>;
  saving?: Promise<Result>;
};

const projection = { _id: 0, id: { $toString: '$_id' }, initialFEN: 1, sideToMove: 1, solution: 1, difficulty: 1 };

async function challengePositions(id: string, seconds: Duration, increment: number, feedbackMs: number) {
  if (feedbackMs !== 500) return null;
  const challenge = await findChallenge(id);
  if (!challenge || challenge.seconds !== seconds || challenge.increment !== increment) return null;
  const rows = await Puzzle.aggregate<Position>([
    { $match: { _id: { $in: challenge.puzzleIds }, status: 'published', isBlocked: { $ne: true } } },
    { $project: projection },
  ]);
  if (rows.length !== 100) return null;
  const byId = new Map(rows.map(puzzle => [puzzle.id, puzzle]));
  // MongoDB's $in does not preserve the order of the original run.
  return challenge.puzzleIds.map(puzzleId => byId.get(String(puzzleId))!);
}

async function samplePositions() {
  const sample = (difficulty: PuzzleDifficulty) => [
    { $match: { difficulty } }, { $sample: { size: sizes[difficulty] } },
  ];
  const [groups] = await Puzzle.aggregate<Record<PuzzleDifficulty, Position[]>>([
    { $match: { isBlocked: { $ne: true }, status: 'published' } },
    { $project: projection },
    { $facet: { easy: sample('easy'), medium: sample('medium'), hard: sample('hard') } },
  ]);
  if (!groups || levels.some(level => groups[level].length !== sizes[level])) return null;
  return levels.flatMap(level => groups[level]);
}

function durationMs(run: Run, solved: number) {
  return run.seconds * 1000 + solved * (run.increment * 1000 + run.feedbackMs);
}

function validAnswers(run: Run, answers: Answer[], now: number) {
  const duration = durationMs(run, answers.length);
  if (now < run.startsAt || now > run.startsAt + duration + DELIVERY_GRACE_MS) return false;
  if (answers.length < run.expected.length && now < run.startsAt + duration) return false;
  return answers.every(({ moves, elapsedMs }, index) => {
    const expected = run.expected[index];
    // Only earlier solutions can extend this move's deadline.
    return expected && elapsedMs >= 0 && elapsedMs < durationMs(run, index) && elapsedMs <= now - run.startsAt
      && (index === 0 || elapsedMs >= answers[index - 1]!.elapsedMs + run.feedbackMs)
      && moves.length === expected.moves.length
      && expected.moves.every((move, i) => move.every((coordinate, j) => moves[i]![j] === coordinate));
  });
}

async function saveRun(id: string, run: Run, answers: Answer[]): Promise<Result> {
  const { userId, seconds, expected, startsAt } = run;
  const solved = answers.length;
  if (solved) {
    await PuzzleCompletion.bulkWrite(answers.map(({ clean, elapsedMs }, index) => {
      const { id: puzzleId, difficulty } = expected[index]!;
      return { updateOne: {
        filter: { _id: `${id}-${index}` },
        update: { $setOnInsert: {
          puzzleId, solvedAt: new Date(startsAt + elapsedMs),
          ...(userId ? { userId, clean, difficulty } : {}),
        } },
        upsert: true,
      } };
    }));
  }
  if (!userId) return { success: true, personal: false, solved };

  const field = run.increment ? `s${seconds}i${run.increment}` : `s${seconds}`;
  const previous = await User.findOneAndUpdate(
    { _id: userId, isBlocked: { $ne: true } },
    { $max: { [`timedRecords.${field}`]: solved } },
    { new: false },
  ).select('timedRecords').lean();
  if (!previous) throw new Error('Account unavailable');
  const best = previous.timedRecords?.[field] ?? 0;
  return { success: true, personal: true, solved, best: Math.max(solved, best), newRecord: solved > best };
}

export function registerTimedPuzzles(
  app: Elysia,
  authenticate: (headers: { cookie?: string | null }) => Promise<{ userId: string } | null>,
) {
  registerPuzzleChallenges(app);
  // Only keep the ordered player moves until the deadline plus delivery time.
  const runs = new Map<string, Run>();

  app.post('/api/puzzles/timed/start', async ({ body, headers, set }) => {
    set.headers['Cache-Control'] = 'no-store';
    try {
      const { seconds, increment = 0, feedbackMs = 0, challengeId: invite } = body;
      const [puzzles, user] = await Promise.all([
        invite ? challengePositions(invite, seconds, increment, feedbackMs) : samplePositions(),
        authenticate(headers),
      ]);
      if (!puzzles) {
        set.status = 409;
        return { success: false, error: invite ? 'Challenge unavailable' : 'Insufficient published puzzles' };
      }

      const runId = randomUUID();
      const expected = puzzles.map(({ id, difficulty, solution }) => ({
        id, difficulty,
        moves: solution.filter((_, i) => i % 2 === 0).map(move => [...move.from, ...move.to]),
      }));
      const run: Run = { seconds, increment, feedbackMs, userId: user?.userId, expected, startsAt: Date.now() + PREPARATION_MS };
      const maxDuration = durationMs(run, expected.length - 1) + feedbackMs;
      run.expiry = setTimeout(() => runs.delete(runId), PREPARATION_MS + maxDuration + DELIVERY_GRACE_MS).unref();
      runs.set(runId, run);
      return { success: true, puzzles, runId, increment, feedbackMs };
    } catch (error) {
      console.error('Starting timed puzzles failed', error);
      set.status = 500;
      return { success: false, error: 'Failed to prepare timed puzzles' };
    }
  }, { body: t.Object({
    seconds: t.Union([t.Literal(10), t.Literal(20), t.Literal(30)]),
    increment: t.Optional(t.Union([t.Literal(0), t.Literal(1), t.Literal(2), t.Literal(3), t.Literal(5), t.Literal(10)])),
    // Older clients advance immediately and never pause the clock.
    feedbackMs: t.Optional(t.Literal(500)),
    challengeId: t.Optional(challengeId),
  }) });

  app.post('/api/puzzles/timed/finish', async ({ body, headers, set }) => {
    const { runId, answers } = body;
    const run = runs.get(runId);
    if (!run || !validAnswers(run, answers, Date.now())) {
      set.status = 400;
      return { success: false, error: 'Invalid or expired run' };
    }
    try {
      const user = await authenticate(headers);
      if (user?.userId !== run.userId) {
        set.status = 403;
        return { success: false, error: 'Account changed during the run' };
      }
      // A retry after a lost response must not credit the same solves twice.
      run.saving ??= saveRun(runId, run, answers).then(async result => {
        if (run.feedbackMs === 500) {
          result.receipt = await signPuzzleResult({
            seconds: run.seconds, increment: run.increment, score: result.solved,
            puzzleIds: run.expected.map(puzzle => puzzle.id),
          });
        }
        // Once saved, keep only the retry window, not all potential bonuses.
        clearTimeout(run.expiry);
        run.expiry = setTimeout(() => runs.delete(runId), DELIVERY_GRACE_MS).unref();
        return result;
      }).catch(error => {
        run.saving = undefined;
        throw error;
      });
      return await run.saving;
    } catch (error) {
      console.error('Saving timed puzzles failed', error);
      set.status = 500;
      return { success: false, error: 'Failed to save timed puzzles' };
    }
  }, { body: t.Object({
    runId: t.String({ maxLength: 36 }),
    answers: t.Array(t.Object({
      clean: t.Boolean(),
      elapsedMs: t.Integer(),
      moves: t.Array(t.Tuple([t.Integer(), t.Integer(), t.Integer(), t.Integer()]), { minItems: 1 }),
    }), { maxItems: 100 }),
  }) });
}
