// Build both apps first, then run node --test scripts/check-pwa.mjs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const root = new URL('../', import.meta.url);
const { chromium } = createRequire(new URL('client/package.json', root))('playwright');

const origin = 'https://chesson.test';

async function openApp(t, app, options = {}) {
  const dist = new URL(`${app}/dist/`, root);
  const { buildId } = JSON.parse(readFileSync(new URL('version.json', dist)));
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    locale: 'ru-RU', ...options, viewport: { width: app === 'mobile' ? 390 : 1120, height: 844 },
  });
  page.setDefaultTimeout(4000);
  await page.clock.install();
  const server = { deployed: buildId, navigations: 0, checks: 0 };
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { success: false } });
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/version.json') {
      server.checks++;
      return route.fulfill({ json: { buildId: server.deployed } });
    }
    if (request.isNavigationRequest()) server.navigations++;
    const file = request.isNavigationRequest() ? 'index.html' : url.pathname.slice(1);
    return route.fulfill({ path: fileURLToPath(new URL(file, dist)) });
  });

  return { page, server, buildId };
}

for (const app of ['client', 'mobile']) {
  test(`${app} detects new builds and only auto-updates an idle home screen`, async t => {
    const { page, server, buildId } = await openApp(t, app);
    const home = page.locator('[data-idle-home]');
    const update = page.getByRole('button', { name: 'Обновить', exact: true });
    await page.goto(origin + '/');
    await home.waitFor();
    await page.locator('.account-stories[open] header button').last().click();
    assert.equal(await page.locator('meta[name="chesson-build"]').getAttribute('content'), buildId);
    assert.ok(server.checks > 0);
    assert.equal(await update.count(), 0);

    if (app === 'mobile') {
      const cdp = await page.context().newCDPSession(page);
      const manifest = await cdp.send('Page.getAppManifest');
      assert.deepEqual(manifest.errors, []);
      const config = JSON.parse(manifest.data);
      assert.equal(config.display, 'standalone');
      assert.equal(config.start_url, '/');
      const sizes = await page.evaluate(async () => {
        const { icons } = await (await fetch('/manifest.json')).json();
        return Promise.all([...icons, document.querySelector('link[rel=apple-touch-icon]')].map(async icon => {
          const image = new Image();
          image.src = icon.src || icon.href;
          await image.decode();
          return [image.naturalWidth, image.naturalHeight];
        }));
      });
      assert.deepEqual(sizes, [[192, 192], [512, 512], [512, 512], [180, 180]]);
      // This intercepted test origin cannot install workers. Check the actual registration on localhost in check-clock.mjs.
      assert.deepEqual(config.shortcuts.map(shortcut => shortcut.url), ['/clock/']);
      await page.evaluate(() => {
        const event = new Event('beforeinstallprompt', { cancelable: true });
        event.prompt = async () => { window.prompted = true; };
        window.dispatchEvent(event);
      });
      await page.getByRole('button', { name: 'Установить ChessOn.Me' }).click();
      assert.equal(await page.evaluate(() => window.prompted), true);
    }

    // Receiving an update must not interrupt a timed puzzle, a match or the queue.
    server.deployed = 'f'.repeat(24);
    for (const path of ['/puzzles/timed/30', '/game/example', '/quick-play', '/challenge/1234567890abcdef']) {
      const previous = server.checks;
      const visits = server.navigations;
      await page.goto(origin + path);
      await page.waitForLoadState('networkidle');
      assert.ok(server.checks > previous);
      assert.equal(await update.count(), 0);
      assert.equal(server.navigations, visits + 1);
    }

    await page.goto(origin + '/puzzles');
    await update.waitFor();
    await page.clock.fastForward(15000);
    assert.equal(server.navigations, 6);
    await page.getByRole('button', { name: 'Позже' }).click();
    assert.equal(await update.count(), 0);
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await update.click();
    await page.waitForLoadState('domcontentloaded');
    await update.waitFor();
    assert.equal(server.navigations, 7);

    await page.goto(origin + '/');
    await home.waitFor();
    await update.waitFor();
    await page.clock.fastForward(15000);
    assert.equal(server.navigations, 8, 'stale HTML does not cause a reload loop');

    server.deployed = buildId;
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await update.waitFor({ state: 'hidden' });
    server.deployed = 'b'.repeat(24);
    await page.clock.fastForward(300000);
    await update.waitFor();
    await page.getByText(/Автообновление через/).waitFor();
    await page.keyboard.press('Escape');
    await page.clock.fastForward(15000);
    assert.equal(server.navigations, 8, 'user input cancels automatic update');
    const beforeResume = server.checks;
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await update.waitFor({ state: 'hidden' });
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.getByText(/Автообновление через/).waitFor();
    assert.ok(server.checks > beforeResume);
    const reload = page.waitForEvent('framenavigated');
    await page.clock.fastForward(13000);
    await reload;
    assert.equal(server.navigations, 9);
  });
}

for (const platform of ['iPhone', 'Android']) {
  test(`mobile install sheet on ${platform}`, async t => {
    const { page } = await openApp(t, 'mobile', { userAgent: 'Mozilla/5.0 (' + platform + ') Mobile', reducedMotion: 'reduce' });
    const dialog = page.locator('dialog.install-sheet[open]');
    const install = page.getByRole('button', { name: 'Установить ChessOn.Me' });
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async url => { window.saved = url; } } });
    });
    await page.goto(origin + '/challenge/1234567890abcdef');
    await page.waitForLoadState('networkidle');
    await page.clock.fastForward(2500);
    assert.equal(await dialog.count(), 0);

    await page.goto(origin + '/?from=invite');
    const intro = page.locator('dialog.account-stories[open]');
    await intro.getByRole('button', { name: 'Закрыть' }).click();
    await page.clock.fastForward(2500);
    assert.equal(await dialog.count(), 0, 'install reminder waits until a later visit');
    await page.reload();
    await install.waitFor();
    assert.equal(await intro.count(), 0);
    if (platform === 'Android') {
      await page.evaluate(() => {
        const offer = new Event('beforeinstallprompt', { cancelable: true });
        offer.prompt = async () => { window.prompted = true; };
        window.dispatchEvent(offer);
      });
    }
    await page.clock.fastForward(2000);
    await dialog.waitFor();
    const box = await dialog.boundingBox();
    assert.ok(Math.abs(box.y + box.height - page.viewportSize().height) < 1);
    await dialog.getByText('Скопировать ссылку').click();
    assert.equal(await page.evaluate(() => window.saved), origin + '/');
    if (platform === 'Android') {
      await dialog.getByText('Установить ChessOn.Me').click();
      assert.equal(await page.evaluate(() => window.prompted), true);
      await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
      await install.waitFor({ state: 'hidden' });
    } else {
      await dialog.getByText(/На экран Домой/).waitFor();
      await page.mouse.move(190, box.y + 16);
      await page.mouse.down();
      await page.mouse.move(190, box.y + 95);
      await page.mouse.up();
    }
    await dialog.waitFor({ state: 'hidden' });
    await page.reload();
    await install.waitFor();
    await page.clock.fastForward(2500);
    assert.equal(await dialog.count(), 0);
    await install.click();
    await dialog.waitFor();
    await page.mouse.click(100, 25);
    await dialog.waitFor({ state: 'hidden' });
    await install.click();
    await dialog.getByRole('button', { name: 'Закрыть' }).click();
    await dialog.waitFor({ state: 'hidden' });

    await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
    await page.reload();
    await page.locator('[data-idle-home]').waitFor();
    assert.equal(await install.count(), 0);
  });
}
