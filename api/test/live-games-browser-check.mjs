// Build admin, client and mobile. Start the isolated API as in live-games-check.mjs.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../client/node_modules/playwright/index.mjs';

const api = 'http://127.0.0.1:43192/api';
const origin = 'http://localhost:5173';
const roomId = crypto.randomUUID();
const browser = await chromium.launch();
const errors = [];
const saved = JSON.stringify({ playerName: 'Saved', gameId: 'other', avatar: '0' });
async function open(app, path, clientId = 'Visitor') {
  const page = await browser.newPage({ locale: 'ru-RU', viewport: { width: app === 'mobile' ? 390 : 1280, height: 844 } });
  page.on('pageerror', err => errors.push(app + ' ' + (err.stack || err.message)));
  page.setDefaultTimeout(5000);
  await page.addInitScript(({ saved, clientId }) => {
    if (!localStorage.gameData) localStorage.setItem('gameData', saved);
    localStorage.setItem('wsClientId', clientId);
    window.roomConnections = 0;
    window.watchConnections = 0;
    window.WebSocket = class extends WebSocket {
      constructor(url) {
        const { pathname, search } = new URL(url);
        if (pathname === '/ws/room') window.roomConnections++;
        if (pathname === '/ws/watch') window.watchConnections++;
        super('ws://127.0.0.1:43192' + pathname + search);
      }
    };
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async url => { window.copied = url; } } });
  }, { saved, clientId });
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/admin/games/live')) {
      const response = await fetch(api + '/admin/games/live', { headers: { 'x-admin-secret': 'live-test' } });
      return route.fulfill({ json: await response.json() });
    }
    if (url.pathname.startsWith('/api/')) return route.fulfill({ json: app === 'admin'
      ? { success: true, stats: {}, users: [], puzzles: [], days: [], pagination: { total: 0, totalPages: 1 } }
      : { success: false } });
    if (url.origin !== origin) return route.abort();
    const file = route.request().isNavigationRequest() ? 'index.html' : url.pathname.slice(1);
    return route.fulfill({ path: fileURLToPath(new URL('../../' + app + '/dist/' + file, import.meta.url)) });
  });
  await page.goto(origin + path);
  return page;
}

const player = new WebSocket('ws://127.0.0.1:43192/ws/room?roomId=' + roomId + '&userName=Alpha&avatar=0&color=white&clientId=Alpha');
try {
  await new Promise((resolve, reject) => { player.onmessage = resolve; player.onerror = reject; });
  const path = '/game/' + roomId;
  const mobile = await open('mobile', path, 'Beta');
  const copy = mobile.getByRole('button', { name: 'Ссылка для зрителей' });
  await copy.click();
  const link = path + '?watch=1';
  assert.equal(await mobile.evaluate(() => window.copied), origin + link);
  assert.equal(await mobile.evaluate(() => JSON.parse(localStorage.gameData).gameId), roomId);
  const admin = await open('admin', '/');
  await admin.getByText('View live games').click();
  const row = admin.getByRole('row').filter({ hasText: 'Alpha' });
  const href = await row.getByRole('link', { name: /Watch live/ }).getAttribute('href');
  assert.ok(href.endsWith(link));
  const desktop = await open('client', link, 'Alpha');
  const phone = await open('mobile', link, 'Alpha');
  const guest = await open('client', path);
  const viewers = [desktop, phone, guest];
  for (const page of viewers) {
    await page.getByText('Прямой эфир').waitFor();
    await page.getByText('Ход белых').waitFor();
    assert.equal(await page.evaluate(() => localStorage.gameData), saved);
    assert.equal(await page.locator('.plasma-btn').count(), 0);
  }
  assert.equal(await desktop.evaluate(() => window.roomConnections), 0);
  assert.equal(await phone.evaluate(() => window.roomConnections), 0);
  player.send(JSON.stringify({ type: 'move', moveData: { from: [4, 6], to: [4, 4], figure: { type: 'pawn', color: 'white' }, FEN: '' } }));
  for (const page of viewers) {
    await page.getByText('Ход чёрных').waitFor();
    await page.getByText(/e4/).waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  if (process.env.SHOTS) {
    for (const [name, page] of Object.entries({ phone, desktop, admin, mobile })) {
      await page.screenshot({ path: process.env.SHOTS + '/' + name + '.png' });
    }
  }
  // Restoring an ordinary invite must reconnect the third visitor read-only.
  // Restoring a seated player should not trigger a spectator connection.
  for (const page of [guest, mobile]) {
    await page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    });
    assert.equal(await page.evaluate(() => window.roomConnections), 1);
  }
  assert.equal(await mobile.evaluate(() => window.watchConnections), 0);
  assert.equal(await guest.evaluate(() => window.watchConnections), 1);
  await guest.getByText('Прямой эфир').waitFor();
  await guest.getByText(/e4/).waitFor();
  await mobile.reload();
  await copy.waitFor();
  await mobile.waitForTimeout(300);
  assert.equal(await mobile.evaluate(() => window.roomConnections), 1);
  await mobile.close();
  await desktop.getByText(/Пауза/).waitFor();
  await desktop.waitForTimeout(12500);
  await desktop.getByText(/Пауза/).waitFor();
  await row.waitFor({ state: 'detached', timeout: 8000 });
  const returning = await open('client', path, 'Beta');
  await returning.getByRole('button', { name: 'Ссылка для зрителей' }).click();
  await phone.getByText('Прямой эфир').waitFor();
  player.send(JSON.stringify({ type: 'resign' }));
  for (const page of viewers) await page.getByText('Победили чёрные').waitFor();
  const stale = await open('mobile', link);
  await stale.getByText('Сейчас эта партия не идёт.').waitFor();
  assert.deepEqual(errors, []);
  console.log('Admin list, player links, desktop, mobile, automatic spectator, move, pause, return, result and stale link passed');
} finally {
  player.close();
  await browser.close();
}
