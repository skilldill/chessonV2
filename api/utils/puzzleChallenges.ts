import { randomBytes } from 'node:crypto';
import { type Elysia, t } from 'elysia';
import { SignJWT, jwtVerify } from 'jose';
import type { Types } from 'mongoose';
import { PuzzleChallenge } from '../models/PuzzleChallenge';
import { Puzzle } from '../models/Puzzle';
import { previewHead } from './challengePreview';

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

export async function publicChallenge(id: string) {
  const challenge = await findChallenge(id);
  if (!challenge || !(await allAvailable(challenge.puzzleIds))) return null;
  const { score, seconds, increment, expiresAt } = challenge;
  return { score, seconds, increment, expiresAt };
}

async function previewImage(id: string, language: string | null, head = false) {
  const result = await publicChallenge(id);
  if (!result) return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });

  // Keep the native renderer off the startup path of the game server.
  const { challengeImage } = await import('./challengeImage');
  const png = await challengeImage(result, language === 'en' ? 'en' : 'ru');
  const ttl = Math.max(0, Math.floor((result.expiresAt.getTime() - Date.now()) / 1000));
  return new Response(head ? null : new Uint8Array(png), { headers: {
    'Content-Type': 'image/png',
    'Content-Length': String(png.length),
    'Cache-Control': 'public, max-age=' + ttl,
  } });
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
    const challenge = await publicChallenge(params.id);
    if (!challenge) {
      set.status = 404;
      return { success: false, error: 'Challenge unavailable' };
    }
    return { success: true, ...challenge };
  }, { params: t.Object({ id: challengeId }) });

  // Nginx inserts this fragment into the built SPA, before any JavaScript runs.
  app.get('/api/puzzles/timed/challenges/:id/meta', async ({ params, query, set }) => {
    set.headers['Cache-Control'] = 'no-store';
    set.headers['Content-Type'] = 'text/plain; charset=utf-8';
    return previewHead(params.id, query.lang === 'en' ? 'en' : 'ru', await publicChallenge(params.id));
  }, { params: t.Object({ id: challengeId }) });

  const imagePath = '/api/puzzles/timed/challenges/:id/preview.png';
  app.get(imagePath, ({ params, query }) => previewImage(params.id, query.lang),
    { params: t.Object({ id: challengeId }) });
  app.head(imagePath, ({ params, query }) => previewImage(params.id, query.lang, true),
    { params: t.Object({ id: challengeId }) });
}
