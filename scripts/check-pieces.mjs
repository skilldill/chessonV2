// Build both applications first, then run node --test scripts/check-pieces.mjs.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const { chromium } = createRequire(new URL('client/package.json', root))('playwright');
const puzzle = {
  id: 'demo', sideToMove: 'white',
  initialFEN: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  solution: [{
    figure: { type: 'pawn', color: 'white' }, from: [4, 6], to: [4, 4],
    FEN: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1',
  }],
};

for (const app of ['client', 'mobile']) {
  test(app + ' piece sets', async t => {
    const browser = await chromium.launch();
    t.after(() => browser.close());
    for (const theme of ['magic', 'dagestan', 'default', 'failed']) {
      await t.test(theme, async t => {
        const mobile = app === 'mobile';
        const chosen = theme === 'failed' ? 'magic' : theme;
        const page = await browser.newPage({ viewport: { width: mobile ? 390 : 1280, height: 844 }, hasTouch: mobile });
        t.after(() => page.close());
        page.setDefaultTimeout(4500);
        const errors = [];
        page.on('pageerror', err => errors.push(err.message));
        const dist = new URL(app + '/dist/', root);
        const origin = 'https://chesson.test';
        const sheets = [];
        const gate = Promise.withResolvers();
        t.after(() => gate.resolve());
        await page.addInitScript(value => localStorage.setItem('chesson_chessboard_theme', value), chosen);
        await page.route('**/*', async route => {
          const url = new URL(route.request().url());
          if (url.pathname.endsWith('/puzzles/demo') && !route.request().isNavigationRequest()) {
            return route.fulfill({ json: { success: true, puzzle } });
          }
          if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { success: false } });
          if (url.origin !== origin) return route.abort();
          if (url.pathname.includes('-pieces-')) {
            sheets.push(url.pathname);
            await gate.promise;
            if (theme === 'failed') return route.abort();
          }
          const file = route.request().isNavigationRequest() ? 'index.html' : url.pathname.slice(1);
          return route.fulfill({ path: fileURLToPath(new URL(file, dist)) });
        });
        await page.goto(origin + '/puzzles/demo', { waitUntil: 'domcontentloaded' });
        const piece = 'div[style*="transition"][style*="left:"][style*="top:"]';
        const fallback = page.locator(piece + ' > svg');
        await fallback.nth(31).waitFor();
        const original = await page.locator(piece).first().elementHandle();
        const tile = await page.locator('.' + chosen + 'LightSquare').first().boundingBox();
        const x = tile.x + tile.width * 4.5;
        const y = tile.y + tile.height * 6.5;
        const tap = (x, y) => mobile ? page.touchscreen.tap(x, y) : page.mouse.click(x, y);
        if (theme === 'magic') await tap(x, y);
        gate.resolve();
        if (theme === 'default' || theme === 'failed') {
          await page.waitForLoadState('networkidle');
          assert.equal(await fallback.count(), 32);
        } else {
          await page.locator('.chess-piece').nth(31).waitFor();
          assert.equal(await original.evaluate(el => el.isConnected), true);
          assert.equal(await fallback.count(), 0);
          const sparks = () => page.evaluate(() => document.getAnimations().filter(a => a.animationName === 'magic-embers').length);
          if (theme === 'dagestan') await tap(x, y);
          assert.equal(await sparks(), theme === 'magic' ? 2 : 0);
          if (process.env.SHOTS) await page.screenshot({path: process.env.SHOTS + '/' + app + theme + '.png',
            clip: {x: tile.x, y: tile.y, width: tile.width * 8, height: tile.height * 8} });
          if (theme === 'magic') {
            await page.emulateMedia({ reducedMotion: 'reduce' });
            assert.equal(await sparks(), 0);
            await page.emulateMedia({ reducedMotion: 'no-preference' });
          }
          if (theme === 'magic' && !mobile) {
            await page.mouse.move(x, y);
            await page.mouse.down();
            await page.mouse.move(x, y - tile.height, {steps: 6});
            await page.locator('[style*="position: fixed"] > .magic-piece').waitFor();
            assert.equal(await sparks(), 2);
            await page.mouse.move(x, y - 2 * tile.height, {steps: 6});
            await page.mouse.up();
          } else {
            await tap(x, y - 2 * tile.height);
          }
          await page.waitForFunction(() => document.querySelectorAll('.chess-piece').length === 32);
          assert.equal(await sparks(), 0);
          await page.waitForTimeout(250);
          assert.ok(await page.locator('.chess-piece').evaluateAll((nodes, [x, y]) => nodes.some(node => {
            const rect = node.getBoundingClientRect();
            return rect.left < x && rect.right > x && rect.top < y && rect.bottom > y;
          }), [x, y - 2 * tile.height]));
        }
        assert.equal(sheets.length, theme === 'default' ? 0 : 1);
        if (sheets.length) assert.ok(sheets[0].includes(chosen + '-pieces-'));
        assert.deepEqual(errors, []);
      });
    }
  });
}
