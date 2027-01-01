// Run after building mobile, with the client's Playwright installed.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname } from 'node:path';
import { test } from 'node:test';

const dist = new URL('../mobile/dist/', import.meta.url);
const { chromium } = createRequire(new URL('../client/package.json', import.meta.url))('playwright');

async function setup(t) {
  const types = { '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html',
    '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
  const network = { online: true };
  const server = createServer((req, res) => {
    // Playwright's offline emulation doesn't always extend to worker fetches.
    if (!network.online) return req.socket.destroy();
    const path = new URL(req.url, 'http://localhost').pathname;
    if (path.startsWith('/api/')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end('{"success":false}');
    }
    const file = new URL(path.slice(1) + (path.endsWith('/') ? 'index.html' : ''), dist);
    try {
      const data = readFileSync(file);
      res.writeHead(200, { 'Content-Type': types[extname(file.pathname)] || 'application/octet-stream',
        'Cache-Control': 'no-store' });
      res.end(data);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const context = await browser.newContext({
    locale: 'ru-RU', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
  });
  context.setDefaultTimeout(5000);
  await context.routeWebSocket('**/*', socket => socket.close());
  await context.route('https://**/*', route => route.abort());
  return { origin, context, network, page: await context.newPage() };
}

const shot = async (page, name) => {
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/' + name + '.png' });
};

async function checkOfflineHome(page) {
  await page.getByText(/Шахматные часы работают без интернета/).waitFor();
  await page.locator('.offline-home img').evaluate(img => img.decode());
  assert.equal(await page.getByRole('button').count(), 1);
  assert.equal(await page.getByRole('link').count(), 0);
  assert.equal(await page.locator('.player').count(), 0);
  await page.getByRole('button', { name: /Открыть часы/ }).waitFor();
}

test('home shows only the clock when connectivity changes and after a cold launch', async t => {
  const { page, context, network, origin } = await setup(t);
  await page.goto(origin + '/');
  const card = page.getByRole('button', { name: /Шахматные часы/ });
  await card.waitFor();
  await card.getByText('Работает без интернета').waitFor();
  const files = await page.evaluate(async () => {
    const names = await caches.keys();
    return (await (await caches.open(names[0])).keys()).map(r => new URL(r.url).pathname);
  });
  assert.ok(files.includes('/clock/index.html'));
  assert.ok(files.every(f => f === '/clock/index.html' || f === '/chesson-logo.svg' || f.startsWith('/assets/')));
  assert.equal(await page.evaluate(() => navigator.serviceWorker.controller.scriptURL), origin + '/clock-sw.js');
  network.online = false;
  await context.setOffline(true);
  await checkOfflineHome(page);
  await shot(page, 'offline-warm');
  network.online = true;
  await context.setOffline(false);
  await page.locator('[data-idle-home]').waitFor();
  network.online = false;
  await context.setOffline(true);
  await checkOfflineHome(page);
  await card.tap();
  await page.waitForURL(origin + '/clock/');
  await page.locator('.player.white').waitFor();
  await page.close();
  const cold = await context.newPage();
  await cold.goto(origin + '/');
  await checkOfflineHome(cold);
  await shot(cold, 'offline-cold');
  await cold.getByRole('button', { name: /Открыть часы/ }).tap();
  await cold.locator('.player.black').waitFor();
  assert.equal(await cold.locator('.brand').count(), 2);
  assert.equal(await cold.evaluate(async () => fetch('/api/test').then(() => true, () => false)), false);
  await cold.getByRole('button', { name: 'Старт' }).tap();
  await cold.locator('.white.active').waitFor();
  await cold.getByRole('button', { name: 'На главную' }).tap();
  await checkOfflineHome(cold);
  network.online = true;
  await context.setOffline(false);
  await cold.locator('[data-idle-home]').waitFor();
  await cold.getByRole('button', { name: /Шахматные часы/ }).tap();
  await cold.getByRole('button', { name: 'Продолжить' }).tap();
  await context.setOffline(true);
  await context.setOffline(false);
  await cold.locator('.white.active').waitFor();
});

test('cached home also works when Wi-Fi is connected but the server is unreachable', async t => {
  const { page, origin, network } = await setup(t);
  await page.goto(origin + '/');
  await page.getByText('Работает без интернета').waitFor();
  network.online = false;
  await page.goto(origin + '/main');
  await checkOfflineHome(page);
  await page.getByRole('button', { name: /Открыть часы/ }).tap();
  await page.locator('.player.black').waitFor();
  await page.getByRole('button', { name: 'На главную' }).tap();
  await checkOfflineHome(page);
  network.online = true;
  await page.evaluate(() => window.dispatchEvent(new Event('pageshow')));
  await page.locator('[data-idle-home]').waitFor();
});

test('clock taps, increment, pause, controls, persistence and expiry', async t => {
  const { page, origin } = await setup(t);
  await page.clock.install({ time: new Date('2026-03-01T10:00:00Z') });
  await page.clock.pauseAt(new Date('2026-03-01T10:01:00Z'));
  await page.goto(origin + '/clock/');
  const button = name => page.getByRole('button', { name, exact: true });
  const white = page.locator('.white');
  const black = page.locator('.black');
  const time = side => side.locator('.digits').textContent();
  await white.waitFor();
  await shot(page, 'clock');
  await black.tap();
  await white.locator('.status').getByText('Ваш ход').waitFor();
  await shot(page, 'running');
  await page.clock.fastForward(2100);
  await white.tap();
  assert.equal(await time(white), '05:01');
  assert.equal(await white.locator('.side').innerText(), 'Ходов 1');
  assert.equal(await black.locator('.side').innerText(), 'Ходов 0');
  assert.ok(await white.isDisabled());
  await button('Пауза').tap();
  const frozen = await time(black);
  await page.clock.fastForward(7000);
  assert.equal(await time(black), frozen);
  await button('Продолжить').tap();
  await button('Настройки времени').tap();
  await shot(page, 'settings');
  await page.getByRole('button', { name: /10 \+ 5/ }).tap();
  await button('Применить и начать заново').tap();
  assert.equal(await time(white), '10:00');
  await button('Настройки времени').tap();
  await button('Вместе').tap();
  const fields = page.locator('select');
  await fields.nth(0).selectOption('0');
  assert.ok(await button('Применить').isDisabled());
  await fields.nth(1).selectOption('8');
  await button('Применить').tap();
  assert.equal(await time(black), '00:08.0');
  await button('Настройки времени').tap();
  await button('Отдельно').tap();
  await fields.nth(3).selectOption('120');
  await fields.nth(5).selectOption('1');
  await shot(page, 'separate');
  await button('Применить').tap();
  await button('Поменять стороны').tap();
  await page.reload();
  await page.locator('.black:nth-of-type(2)').waitFor();
  assert.equal(await time(black), '2:00:08');
  for (const [width, height] of [[320, 568], [844, 390], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await shot(page, 'screen-' + width);
    assert.ok(await page.evaluate(() => Array.from(document.querySelectorAll('.digits,nav button'))
      .every(el => el.scrollWidth <= el.clientWidth + 1)));
  }
  await button('Старт').tap();
  await page.clock.fastForward(9000);
  await page.locator('.white.out').waitFor();
  assert.equal(await time(white), '00:00');
  assert.ok(await white.isDisabled());
  await page.locator('.primary').tap();
  assert.equal(await time(white), '00:08.0');
});

test('clock restores a revoked wake lock offline and releases it on hide, pause and expiry', async t => {
  const { page, context, network, origin } = await setup(t);
  await page.clock.install({ time: new Date('2026-03-01T10:00:00Z') });
  await page.clock.pauseAt(new Date('2026-03-01T10:01:00Z'));
  await page.addInitScript(() => {
    window.wake = { requests: 0, active: 0, deny: false, hold: false };
    Object.defineProperty(navigator, 'wakeLock', { value: {
      async request(type) {
        if (type !== 'screen') throw new Error('Expected screen wake lock');
        const state = window.wake;
        state.requests++;
        if (state.deny) throw new DOMException('Power saving', 'NotAllowedError');
        if (state.hold) await new Promise(resolve => { state.resolve = resolve; });
        const lock = new EventTarget();
        lock.released = false;
        state.active++;
        state.revoke = lock.release = async () => {
          if (lock.released) return;
          lock.released = true;
          state.active--;
          lock.dispatchEvent(new Event('release'));
        };
        return lock;
      },
    } });
  });
  const primary = page.locator('.primary');
  const check = async (requests, active) => {
    assert.deepEqual(await page.evaluate(() => [window.wake.requests, window.wake.active]), [requests, active]);
  };
  await page.goto(origin + '/');
  await page.getByText('Работает без интернета').waitFor();
  network.online = false;
  await context.setOffline(true);
  await page.goto(origin + '/clock/');
  await primary.waitFor();
  await check(0, 0);
  await primary.tap();
  await check(1, 1);
  await page.evaluate(() => window.wake.revoke());
  await page.clock.fastForward(1100);
  await check(2, 1);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('pagehide'));
  });
  await page.clock.fastForward(30000);
  await check(2, 0);
  await page.evaluate(() => {
    delete document.hidden;
    window.dispatchEvent(new Event('pageshow'));
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
  });
  await check(3, 1);
  await page.locator('.white.active').tap();
  await check(3, 1);
  await primary.tap();
  await page.clock.fastForward(30000);
  await check(3, 0);

  // The system can refuse the initial request or grant it only after the user pauses.
  await page.evaluate(() => { window.wake.deny = true; });
  await primary.tap();
  for (const delay of [1100, 4100, 15100, 30000]) await page.clock.fastForward(delay);
  await check(7, 0);
  await page.evaluate(() => { window.wake.deny = false; window.wake.hold = true; });
  await page.locator('.black.active').tap();
  await check(8, 0);
  await primary.tap();
  await page.evaluate(() => { window.wake.hold = false; window.wake.resolve(); });
  await page.clock.fastForward(30000);
  await check(8, 0);
  await primary.tap();
  await check(9, 1);
  await page.clock.fastForward(310000);
  await page.locator('.white.out').waitFor();
  await check(9, 0);
});

test('offline openings wait for a new launch and are removed only after API confirmation', async t => {
  const { page, context, network, origin } = await setup(t);
  const requests = [];
  let success = false;
  const endpoint = '**/clock/opens';
  await context.route(endpoint, route => {
    requests.push(route.request().postDataJSON().events);
    return route.fulfill({ status: success ? 200 : 503, json: { success },
      headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  const queued = () => page.evaluate(() => Object.keys(localStorage)
    .filter(key => key.startsWith('chesson:clock-open:')).length);
  await page.clock.install({ time: new Date('2026-03-01T20:59:30Z') });
  await page.goto(origin + '/');
  await page.getByText('Работает без интернета').waitFor();
  network.online = false;
  await context.setOffline(true);
  await page.getByRole('button', { name: /Открыть часы/ }).tap();
  await page.locator('.player.white').waitFor();
  await page.getByRole('button', { name: 'Старт' }).tap();
  await page.getByRole('button', { name: 'Пауза' }).tap();
  assert.equal(await queued(), 1);
  await page.clock.fastForward(60000);
  await page.reload();
  await page.locator('.player.white').waitFor();
  assert.equal(await queued(), 2);
  await page.getByRole('button', { name: 'На главную' }).tap();
  await checkOfflineHome(page);
  network.online = true;
  await context.setOffline(false);
  await page.locator('[data-idle-home]').waitFor();
  assert.equal(requests.length, 0);
  assert.equal(await queued(), 2);

  const failed = page.waitForResponse(endpoint);
  await page.reload();
  assert.equal((await failed).status(), 503);
  assert.equal(await queued(), 2);
  assert.deepEqual(requests[0].map(e => e.date).sort(), ['2026-03-01', '2026-03-02']);
  assert.notEqual(requests[0][0].id, requests[0][1].id);
  success = true;
  await page.reload();
  await page.waitForFunction(() => !Object.keys(localStorage).some(k => k.startsWith('chesson:clock-open:')));
  assert.deepEqual(requests[1].map(e => e.id).sort(), requests[0].map(e => e.id).sort());
  const sent = page.waitForResponse(endpoint);
  await page.getByRole('button', { name: /Шахматные часы/ }).tap();
  assert.equal((await sent).status(), 200);
  assert.equal(requests.length, 3);
  assert.equal(requests[2].length, 1);
});
