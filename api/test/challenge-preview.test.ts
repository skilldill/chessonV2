import { expect, test } from 'bun:test';
import { previewCopy, previewHead } from '../utils/challengePreview';
import { challengeImage } from '../utils/challengeImage';

test('Russian plural forms, no bonus and a perfect score', () => {
  for (const [score, unit] of [[0, 'задач'], [1, 'задача'], [2, 'задачи'], [11, 'задач'],
    [14, 'задач'], [21, 'задача'], [32, 'задачи'], [100, 'задач']] as const) {
    const copy = previewCopy({ score, seconds: 20, increment: 0 }, 'ru');
    expect(copy.unit).toBe(unit);
    expect(copy.timer).toBe('20 с');
    expect(copy.description).not.toContain('+0');
    expect(copy.question).toBe(score === 100 ? 'Сможешь повторить?' : 'Сможешь лучше?');
  }
});

test('each share has its own canonical URL, large image and description', () => {
  const head = previewHead('abcdefgh12345678', 'en', { score: 100, seconds: 30, increment: 1 });
  expect(head).toContain('https://game.chesson.me/challenge/abcdefgh12345678?lang=en');
  expect(head).toContain('100 chess puzzles');
  expect(head).toContain('Can you match it?');
  expect(head).toContain('summary_large_image');
  expect(head).toContain('og:image:height');
});

test('the image cache shares renders only for identical score, clock and language', async () => {
  const result = { score: 14, seconds: 30, increment: 2 };
  const first = challengeImage(result, 'ru');
  expect(challengeImage({ ...result }, 'ru')).toBe(first);
  const card = await first;
  expect(card.length).toBeLessThan(1024 * 1024);
  for (const change of [{ score: 15 }, { increment: 0 }, { seconds: 20 }]) {
    expect(card.equals(await challengeImage({ ...result, ...change }, 'ru'))).toBe(false);
  }
  expect(card.equals(await challengeImage(result, 'en'))).toBe(false);
});
