// Run after building client and mobile with node --test scripts/check-login.mjs.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const root = new URL('../', import.meta.url);
const { chromium } = createRequire(new URL('client/package.json', root))('playwright');

for (const app of ['client', 'mobile']) {
  test(`${app}: login replaces the guest link with the profile without reloading`, async t => {
    const browser = await chromium.launch();
    t.after(() => browser.close());
    const page = await browser.newPage({
      locale: 'ru-RU', serviceWorkers: 'block',
      viewport: { width: app === 'client' ? 1200 : 390, height: 844 },
    });
    page.setDefaultTimeout(4000);
    const origin = app === 'client' ? 'https://game.chesson.me' : 'https://mobile.chesson.me';
    const dist = new URL(`${app}/dist/`, root);
    const user = { login: 'player', name: 'Knight', avatar: '2' };
    let signedIn = false;
    let navigations = 0;
    await page.routeWebSocket('**/*', socket => socket.close());
    await page.route('**/*', route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname.endsWith('/auth/login')) {
        signedIn = request.postDataJSON().password === 'valid';
        return route.fulfill({ json: signedIn ? { success: true, user } : { success: false, error: 'Invalid login' } });
      }
      if (url.pathname.endsWith('/auth/me')) {
        return route.fulfill({ json: signedIn ? { success: true, user } : { success: false } });
      }
      if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { success: false } });
      if (request.isNavigationRequest()) navigations++;
      const file = request.isNavigationRequest() ? 'index.html' : url.pathname.slice(1);
      return route.fulfill({ path: fileURLToPath(new URL(file, dist)) });
    });

    await page.goto(origin + '/');
    const login = page.locator('a[href="/login"]');
    await login.click();
    await page.locator('input[type="text"]').fill(user.login);
    const password = page.locator('input[type="password"]');
    await password.fill('invalid');
    await page.locator('button[type="submit"]').click();
    await page.getByText('Invalid login').waitFor();
    assert.equal(await page.locator('button[title="@Knight"]').count(), 0);

    await password.fill('valid');
    await page.locator('button[type="submit"]').click();
    await page.waitForURL(origin + '/main');
    await page.locator('button[title="@Knight"] img').waitFor();
    assert.equal(await login.count(), 0);
    assert.equal(navigations, 1);
  });
}
