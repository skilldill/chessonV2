// Run after building client and mobile with node --test scripts/check-login.mjs.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const root = new URL('../', import.meta.url);
const { chromium } = createRequire(new URL('client/package.json', root))('playwright');

for (const app of ['client', 'mobile']) {
  async function setup(t, { signedIn = false, puzzles } = {}) {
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
    let navigations = 0;
    let profileRequests = 0;
    let friendRequests = 0;
    await page.routeWebSocket('**/*', socket => socket.close());
    await page.route('**/*', route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname.endsWith('/auth/logout')) {
        signedIn = false;
        return route.fulfill({ json: { success: true } });
      }
      if (url.pathname.endsWith('/auth/login')) {
        signedIn = request.postDataJSON().password === 'valid';
        return route.fulfill({ json: signedIn ? { success: true, user } : { success: false, error: 'Invalid login' } });
      }
      if (url.pathname.endsWith('/friends') && url.searchParams.get('summary') === '1') {
        friendRequests++;
        return route.fulfill({ json: { success: true, online: friendRequests === 1 ? 2 : 0 } });
      }
      if (url.pathname.endsWith('/auth/me')) {
        return route.fulfill({ json: signedIn ? { success: true, user } : { success: false } });
      }
      if (url.pathname.endsWith('/auth/puzzle-results')) {
        return route.fulfill({ json: { success: true, results: signedIn ? [] : null } });
      }
      if (url.pathname.endsWith('/auth/profile-stats')) {
        profileRequests++;
        const today = '2026-03-15';
        const activity = { [today]: { total: 7, clean: 4 }, '2026-03-14': { total: 2, clean: 1 } };
        return route.fulfill({ json: { success: true, today, puzzles: puzzles ?? { activity } } });
      }
      if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { success: false } });
      if (request.isNavigationRequest()) navigations++;
      const file = request.isNavigationRequest() ? 'index.html' : url.pathname.slice(1);
      return route.fulfill({ path: fileURLToPath(new URL(file, dist)) });
    });

    return { page, origin, user, friendRequests: () => friendRequests, navigations: () => navigations, profileRequests: () => profileRequests };
  }

  test(`${app}: home only highlights puzzles for a signed-in streak of four or more`, async t => {
    const solved = { total: 1 };
    const activity = {
      '2026-03-12': solved, '2026-03-13': solved, '2026-03-14': solved,
    };
    const { page, origin } = await setup(t, { signedIn: true, puzzles: { activity } });
    const card = page.locator('a[href="/puzzles"]');
    const open = async () => {
      const loaded = page.waitForResponse(r => r.url().includes('/auth/profile-stats?'));
      await page.goto(origin + '/main');
      const url = new URL((await loaded).url());
      assert.equal(url.searchParams.get('scope'), 'recent-puzzle-days');
      assert.ok(url.searchParams.get('zone'));
      await card.waitFor();
    };
    await open();
    assert.equal(await page.locator('dialog.account-stories').count(), 0);
    assert.equal(await card.getAttribute('data-tone'), 'green');
    assert.equal(await card.locator('.streak-flame').count(), 0);
    assert.equal(await card.getByText(/^Серия /).count(), 0);

    // Today is still open, so the four previous days count.
    activity['2026-03-11'] = solved;
    await open();
    await card.locator('.streak-flame').waitFor();
    assert.equal(await card.getAttribute('data-tone'), 'fire');
    await card.getByText('Серия 4 дня', { exact: true }).waitFor();
    const sparks = card.locator('.streak-embers');
    assert.ok(await sparks.evaluate(el => el.getAnimations({ subtree: true }).length > 0));
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await sparks.waitFor({ state: 'hidden' });
    for (let i = 5; i <= 21; i++) {
      activity[new Date(Date.UTC(2026, 2, 15 - i)).toISOString().slice(0, 10)] = solved;
    }
    await open();
    await card.getByText('Серия 21 день', { exact: true }).waitFor();
    await card.click();
    await page.waitForURL(origin + '/puzzles');
    await page.locator('.puzzle-streak').getByText('21 день').waitFor();
    assert.equal(await page.locator('.streak-flame').count(), 3);
  });

  test(`${app}: puzzle streak stages, missed days and reduced motion`, async t => {
    const solved = { total: 1, clean: 0 };
    const activity = {
      '2026-03-10': solved, // Separated from the streak by a day without a solution.
      '2026-03-12': solved,
      '2026-03-13': solved, '2026-03-14': solved,
    };
    const { page, origin } = await setup(t, { signedIn: true, puzzles: { activity } });
    const check = async (label, stage, flames) => {
      await page.goto(origin + '/puzzles');
      const card = page.locator('.puzzle-streak');
      await card.getByText(label, { exact: true }).waitFor();
      assert.equal(await card.getAttribute('data-stage'), stage);
      assert.equal(await card.locator('.streak-flame').count(), flames);
      assert.equal(await card.locator('.streak-embers').count(), stage === 'hot' ? 1 : 0);
      assert.equal(await page.locator('.pf-calendar, #activity').count(), 0);
      assert.equal(await card.locator('[aria-controls], button').count(), 0);
    };
    await check('3 дня', 'warm', 1);
    activity['2026-03-15'] = { total: 19, clean: 15 };
    await check('4 дня', 'hot', 3);
    const sparks = page.locator('.streak-embers');
    assert.ok(await sparks.evaluate(el => {
      const spark = el.firstElementChild;
      const [animation] = spark.getAnimations();
      animation.pause();
      animation.currentTime = animation.effect.getTiming().duration * .75;
      return spark.getBoundingClientRect().bottom < el.getBoundingClientRect().top;
    }));
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await sparks.waitFor({ state: 'hidden' });
    delete activity['2026-03-13'];
    await check('2 дня', 'warm', 1);
    delete activity['2026-03-14'];
    await check('1 день', 'idle', 0);
    delete activity['2026-03-15'];
    await check('0 дней', 'idle', 0);
  });

  test(`${app}: guest stories are shown once and lead to login from every slide`, async t => {
    const { page, origin } = await setup(t);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const dialog = page.locator('dialog.account-stories[open]');
    await page.goto(origin + '/puzzles');
    await page.locator('.streak-guest').waitFor();
    assert.equal(await dialog.count(), 0);
    await page.goto(origin + '/');
    await dialog.waitFor();
    const box = await dialog.boundingBox();
    if (app === 'mobile') assert.equal(box.height, page.viewportSize().height);
    else assert.ok(box.width < page.viewportSize().width / 2);
    const auth = dialog.getByRole('link', { name: 'К авторизации' });
    for (const story of ['activity', 'streak', 'friends', 'theme']) {
      assert.equal(await dialog.getAttribute('data-story'), story);
      assert.equal(await auth.getAttribute('href'), '/login');
      if (story !== 'theme') await dialog.getByRole('button', { name: 'Следующая история' }).click();
    }
    await page.keyboard.press('ArrowLeft');
    assert.equal(await dialog.getAttribute('data-story'), 'friends');
    await auth.click();
    await page.waitForURL(origin + '/login');
    await page.goBack();
    await page.locator('[data-idle-home]').waitFor();
    assert.equal(await dialog.count(), 0);
    await page.reload();
    await page.locator('a[href="/login"]').waitFor();
    assert.equal(await dialog.count(), 0);
  });

  for (const signedIn of [true, false]) {
    test(`${app}: no intro after signing out of a ${signedIn ? 'restored' : 'new'} session`, async t => {
      const { page, origin, user } = await setup(t, { signedIn });
      await page.route('**/auth/profile-stats?**', route => route.fulfill({ json: { success: false } }));
      if (!signedIn) {
        await page.goto(origin + '/login');
        await page.locator('input[type="text"]').fill(user.login);
        await page.locator('input[type="password"]').fill('valid');
        await page.locator('button[type="submit"]').click();
        await page.waitForURL(origin + '/main');
      }
      await page.goto(origin + '/profile');
      await page.getByRole('button', { name: 'Меню профиля' }).click();
      await page.getByRole('button', { name: 'Выйти', exact: true }).click();
      await page.waitForURL(origin + '/login');
      await page.goto(origin + '/');
      await page.locator('[data-idle-home]').waitFor();
      await page.locator('a[href="/login"]').waitFor();
      assert.equal(await page.locator('dialog.account-stories').count(), 0);
    });
  }

  test(`${app}: login replaces the guest link with the profile without reloading`, async t => {
    const { page, origin, user, navigations, profileRequests, friendRequests } = await setup(t);
    await page.goto(origin + '/');
    const intro = page.locator('dialog.account-stories[open]');
    await intro.getByRole('button', { name: 'Закрыть' }).click();
    await intro.waitFor({ state: 'detached' });
    const login = page.locator('a[href="/login"]');
    const card = page.locator('a[href="/puzzles"]');
    await card.waitFor();
    assert.equal(await card.getAttribute('data-tone'), 'green');
    assert.equal(await card.locator('.streak-flame').count(), 0);
    assert.equal(await card.getByText(/^Серия /).count(), 0);
    assert.equal(profileRequests(), 0);
    const friends = page.locator('a[href="/friends"]');
    const language = page.getByText('RU', { exact: true });
    await language.waitFor();
    assert.equal(await friends.count(), 0);
    assert.equal(friendRequests(), 0);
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
    const badge = friends.getByText('2', { exact: true });
    await badge.waitFor();
    const before = await badge.boundingBox();
    await badge.hover();
    await page.waitForFunction(width => document.querySelector('.friends-button span').offsetWidth > width + 15, before.width);
    assert.equal(await badge.getAttribute('data-label'), 'В сети');
    assert.equal(await language.count(), 0);
    assert.equal(friendRequests(), 1);
    await card.click();
    await page.waitForURL(origin + '/puzzles');
    const refreshed = page.waitForResponse(response => response.url().includes('/friends?summary=1'));
    await page.goBack();
    await refreshed;
    await friends.waitFor();
    await friends.locator('span').waitFor({ state: 'detached' });
    assert.equal(friendRequests(), 2);
    assert.equal(navigations(), 1);
  });

  test(`${app}: guests see blurred streak and return to puzzles after signing in`, async t => {
    const { page, origin, profileRequests, user, navigations } = await setup(t);
    await page.goto(origin + '/puzzles');
    const guest = page.locator('.streak-guest');
    await guest.getByText('Войдите, чтобы увидеть серию').waitFor();
    const preview = guest.locator('.streak-preview');
    assert.equal(await preview.getAttribute('aria-hidden'), 'true');
    assert.match(await preview.evaluate(el => getComputedStyle(el).filter), /blur\(/);
    assert.equal(await page.locator('.puzzle-accuracy').evaluate(el => getComputedStyle(el).filter), 'none');
    assert.equal(profileRequests(), 0);
    assert.equal(await page.locator('.pf-calendar, #activity, .puzzle-streak[aria-controls]').count(), 0);
    const accuracy = await page.locator('.puzzle-accuracy').boundingBox();
    const streak = await guest.boundingBox();
    assert.ok(accuracy.x + accuracy.width < streak.x);
    assert.equal(accuracy.y, streak.y);
    assert.equal(accuracy.height, streak.height);

    await guest.getByRole('link', { name: 'Войти' }).click();
    await page.waitForURL(origin + '/login');
    await page.locator('input[type="text"]').fill(user.login);
    await page.locator('input[type="password"]').fill('valid');
    await page.locator('button[type="submit"]').click();
    await page.waitForURL(origin + '/puzzles');
    await page.locator('.puzzle-streak').getByText('2 дня').waitFor();
    assert.equal(await guest.count(), 0);
    assert.equal(navigations(), 1);
  });
}
