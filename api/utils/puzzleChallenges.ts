import { randomBytes } from 'node:crypto';
import { type Elysia, t } from 'elysia';
import { SignJWT, jwtVerify } from 'jose';
import type { Types } from 'mongoose';
import { PuzzleChallenge } from '../models/PuzzleChallenge';
import { Puzzle } from '../models/Puzzle';

const lifetime = 30 * 24 * 60 * 60 * 1000;
const audience = 'chesson-puzzle-challenge';
// Only unpublished results need this key. Shared links resolve entirely from MongoDB.
const key = process.env.PUZZLE_CHALLENGE_SECRET
  ? new TextEncoder().encode(process.env.PUZZLE_CHALLENGE_SECRET)
  : randomBytes(32);

type ResultData = { seconds: number; increment: number; score: number; puzzleIds: string[] };

// The player can stay on the last board long after the in-memory run is gone.
// Sign exactly the verified settings, score and order, without any account data.
export function signPuzzleResult(data: ResultData) {
  return new SignJWT(data).setProtectedHeader({ alg: 'HS256' })
    .setAudience(audience).setJti(randomBytes(12).toString('base64url'))
    .setExpirationTime('24h').sign(key);
}

export function findChallenge(id: string) {
  return PuzzleChallenge.findOne({ _id: id, expiresAt: { $gt: new Date(Date.now()) } }).lean();
}

export const challengeId = t.String({ pattern: '^[A-Za-z0-9_-]{16}$' });

async function allAvailable(ids: (string | Types.ObjectId)[]) {
  const count = await Puzzle.countDocuments({
    _id: { $in: ids }, status: 'published', isBlocked: { $ne: true },
  });
  return count === 100;
}

export function registerPuzzleChallenges(app: Elysia) {
  app.post('/api/puzzles/timed/challenges', async ({ body, set }) => {
    set.headers['Cache-Control'] = 'no-store';
    const verified = await jwtVerify<ResultData>(body.receipt, key, {
      audience, algorithms: ['HS256'],
    }).catch(() => null);
    if (!verified?.payload.jti) {
      set.status = 400;
      return { success: false, error: 'Invalid or expired result' };
    }
    const { jti: id, score, seconds, increment, puzzleIds } = verified.payload;
    if (!(await allAvailable(puzzleIds))) {
      set.status = 409;
      return { success: false, error: 'Challenge unavailable' };
    }
    // A repeat click or a retry returns the original URL and expiry.
    const challenge = await PuzzleChallenge.findOneAndUpdate(
      { _id: id },
      { $setOnInsert: { score, seconds, increment, puzzleIds, expiresAt: new Date(Date.now() + lifetime) } },
      { upsert: true, new: true, runValidators: true },
    ).lean();
    return { success: true, id, expiresAt: challenge.expiresAt };
  }, { body: t.Object({ receipt: t.String({ minLength: 1, maxLength: 5000 }) }) });

  app.get('/api/puzzles/timed/challenges/:id', async ({ params, set }) => {
    set.headers['Cache-Control'] = 'no-store';
    const challenge = await findChallenge(params.id);
    if (!challenge || !(await allAvailable(challenge.puzzleIds))) {
      set.status = 404;
      return { success: false, error: 'Challenge unavailable' };
    }
    const { score, seconds, increment, expiresAt } = challenge;
    return { success: true, score, seconds, increment, expiresAt };
  }, { params: t.Object({ id: challengeId }) });
}
