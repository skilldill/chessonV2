import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';

const root = new URL('../', import.meta.url);
const siteRequire = createRequire(new URL('site/package.json', root));
const { parse, serialize } = siteRequire('parse5');
const attr = (node, name) => node.attrs?.find(item => item.name === name)?.value;
const text = node => node.value ?? (node.childNodes ?? []).map(text).join('');
const elements = (node, tag) => [...(node.tagName === tag ? [node] : []), ...(node.childNodes ?? []).flatMap(child => elements(child, tag))];

function savePreview(project, lang, doc) {
  if (!process.env.HOME_PREVIEW_DIR) return;
  const cssDirectory = new URL(`${project}/dist/${project === 'site' ? '_astro/' : 'assets/'}`, root);
  const css = readdirSync(cssDirectory).filter(name => name.endsWith('.css')).map(name => readFileSync(new URL(name, cssDirectory), 'utf8')).join('\n');
  const clean = node => {
    if (node.childNodes) node.childNodes = node.childNodes.filter(child => child.tagName !== 'script').map(clean);
    return node;
  };
  const logo = new URL(`${project}/public/chesson-logo.svg`, root);
  for (const img of elements(doc, 'img')) {
    const src = img.attrs.find(item => item.name === 'src');
    if (src?.value === '/chesson-logo.svg') src.value = `data:image/svg+xml;base64,${readFileSync(logo).toString('base64')}`;
  }
  const html = serialize(clean(doc)).replace('<head>', `<head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style>`);
  mkdirSync(process.env.HOME_PREVIEW_DIR, { recursive: true });
  writeFileSync(`${process.env.HOME_PREVIEW_DIR}/${project}-${lang}.html`, html);
}

for (const [path, lang] of [['index.html', 'en'], ['ru/index.html', 'ru']]) {
  test(`site/${lang}: hero has a 3D button and the cards below prioritize friend and bot`, () => {
    const doc = parse(readFileSync(new URL(`site/dist/${path}`, root), 'utf8'));
    const main = elements(doc, 'main')[0];
    const sections = main.childNodes.filter(node => node.tagName === 'section');
    const hero = sections[0];
    const heroButton = elements(hero, 'a').find(link => attr(link, 'id') === 'create-room-btn');
    assert.ok(attr(hero, 'class').split(/\s+/).includes('h-screen'));
    assert.equal(text(heroButton).trim(), lang === 'ru' ? 'Играть' : 'Play');
    assert.equal(attr(heroButton, 'href'), 'https://game.chesson.me/');
    const threeDButton = elements(hero, 'a').find(link => attr(link, 'href') === 'https://3d.chesson.me/');
    assert.equal(text(threeDButton).trim(), lang === 'ru' ? '3D-шахматы' : '3D chess');
    const cards = sections[1];
    const entries = elements(cards, 'a').filter(link => attr(link, 'data-home-game-mode'));
    assert.deepEqual(entries.map(link => attr(link, 'data-home-game-mode')), ['friend', 'bot']);
    assert.ok(attr(entries[0], 'class').includes('bg-[#140F35]'));
    assert.ok(attr(entries[1], 'class').includes('bg-rose-950/20'));
    assert.deepEqual(entries.map(link => text(elements(link, 'h2')[0])), lang === 'ru' ? ['Играть с другом', 'Играть с ботом'] : ['Play with a friend', 'Play with a bot']);
    assert.ok(entries.every(link => attr(link, 'class').includes('min-h-[190px]')));
    const links = elements(cards, 'a');
    assert.ok(!links.some(link => /\/quick-play|\/puzzles/.test(attr(link, 'href') ?? '')));
    assert.ok(!links.some(link => attr(link, 'href') === 'https://3d.chesson.me/'));
    assert.ok(!/3D|Объёмная доска|on-screen clocks/.test(text(cards)));
    assert.ok(links.findIndex(link => attr(link, 'href') === 'https://chesson.me/tournaments/') > links.indexOf(entries[1]));
    assert.equal(elements(cards, 'button').length, 0);
    assert.equal(attr(elements(doc, 'link').find(link => attr(link, 'rel') === 'canonical'), 'href'), `https://chesson.me/${lang === 'ru' ? 'ru/' : ''}`);
  });
}

test('site cards preserve the selected mode on desktop/mobile, refresh request IDs and leave 3D untouched', () => {
  const source = readFileSync(new URL('site/src/scripts/homeGameLinks.ts', root), 'utf8');
  const code = siteRequire('esbuild').transformSync(source, { loader: 'ts', format: 'cjs' }).code;
  for (const [width, agent, host] of [[1440, 'Desktop', 'game.chesson.me'], [390, 'Desktop', 'mobile.chesson.me'], [1440, 'Android', 'mobile.chesson.me']]) {
    const module = { exports: {} };
    const links = ['friend', 'bot'].map(mode => ({ href: `https://game.chesson.me/create-room?mode=${mode}&autoStart=1&gameMode=standard&timeMinutes=${mode === 'bot' ? 30 : 10}&incrementSeconds=0`, addEventListener: (_event, callback) => { links.find(link => new URL(link.href).searchParams.get('mode') === mode).click = callback; } }));
    const threeD = { href: 'https://3d.chesson.me/' };
    let id = 0;
    const crypto = { randomUUID: () => `attempt-${++id}` };
    runInNewContext(code, { module, exports: module.exports, URL, window: { innerWidth: width }, navigator: { userAgent: agent }, crypto, document: { querySelectorAll: selector => selector === '[data-home-game-mode]' ? links : [...links, threeD] } });
    module.exports.setupHomeGameLinks();
    for (const [index, link] of links.entries()) {
      assert.equal(new URL(link.href).hostname, host);
      link.click(); const first = new URL(link.href).searchParams.get('requestId');
      link.click(); const second = new URL(link.href);
      assert.notEqual(first, second.searchParams.get('requestId'));
      assert.equal(second.searchParams.get('mode'), index === 0 ? 'friend' : 'bot');
      assert.equal(second.searchParams.get('timeMinutes'), index === 0 ? '10' : '30');
    }
    delete crypto.randomUUID;
    assert.doesNotThrow(() => links[0].click());
    assert.equal(threeD.href, 'https://3d.chesson.me/');
  }
});

for (const project of ['client', 'mobile']) {
  const require = createRequire(new URL(`${project}/package.json`, root));
  const { buildSync } = require('esbuild');
  const contents = `export { ${project === 'client' ? 'HomeDashboard' : 'default'} as Home } from './src/screens/HomeScreen/HomeScreen';
    export { resources } from './src/i18n/resources';
    export { RoomTimeModal } from './src/components/RoomTimeModal/RoomTimeModal';
    export { parseFriendGameSettings } from './src/utils/friendGameEntry';
    export { parseBotGameSettings } from './src/utils/botGameEntry';`;
  const output = buildSync({ stdin: { contents, resolveDir: fileURLToPath(new URL(`${project}/`, root)), loader: 'tsx' }, bundle: true, write: false, platform: 'node', format: 'cjs', packages: 'external', jsx: 'automatic', loader: { '.png': 'dataurl', '.svg': 'dataurl', '.jpg': 'dataurl', '.css': 'empty' }, define: { 'import.meta.env': JSON.stringify({ VITE_TEST_MODE: true }) } });
  const module = { exports: {} };
  runInNewContext(output.outputFiles[0].text, { module, exports: module.exports, require: name => name === 'react-chessboard-ui' ? {} : require(name), console, window: { innerHeight: 844 }, localStorage: { getItem: () => null }, URLSearchParams, crypto: globalThis.crypto });
  const { Home, RoomTimeModal, resources, parseFriendGameSettings, parseBotGameSettings } = module.exports;
  const { createElement } = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const { MemoryRouter } = require('react-router-dom');
  const { I18nextProvider } = require('react-i18next');

  for (const lang of ['ru', 'en']) {
    const i18n = require('i18next').createInstance();
    await i18n.init({ lng: lang, resources, interpolation: { escapeValue: false } });
    const render = (component, props) => {
      const element = createElement(I18nextProvider, { i18n }, createElement(MemoryRouter, null, createElement(component, props)));
      return parse(renderToStaticMarkup(element));
    };
    test(`${project}/${lang}: friend and bot lead, Labs and 3D are hidden, other modes remain available`, () => {
      const doc = render(Home);
      savePreview(project, lang, doc);
      const buttons = elements(doc, 'button');
      const labels = buttons.map(text);
      const friend = resources[lang].translation['home.playWithFriend'];
      const bot = resources[lang].translation['home.playWithBot'];
      const friendIndex = labels.findIndex(label => label.includes(friend));
      const botIndex = labels.findIndex(label => label.includes(bot));
      const quickIndex = labels.findIndex(label => label.includes(resources[lang].translation['room.quickPlay']));
      assert.ok(friendIndex >= 0 && botIndex > friendIndex && quickIndex > botIndex);
      assert.ok(attr(buttons[friendIndex], 'class').includes('bg-[#1') || attr(buttons[friendIndex], 'class').includes('bg-[#130F2B]'));
      assert.ok(attr(buttons[botIndex], 'class').includes('bg-rose-950/20') || attr(buttons[botIndex], 'class').includes('bg-[#2A0D24]'));
      assert.ok(attr(buttons[quickIndex], 'class').includes('bg-sky-950/20'));
      const puzzles = elements(doc, 'a').find(link => attr(link, 'href') === '/puzzles');
      assert.ok(attr(puzzles, 'class').includes('bg-emerald-950/20'));
      if (project === 'client') {
        const action = elements(buttons[friendIndex], 'span').find(node => text(node).trim() === resources[lang].translation['home.createInvite']);
        assert.ok(action);
        assert.ok(!attr(action, 'class').split(/\s+/).includes('border-t'));
      }
      assert.ok(!text(doc).includes('Labs'));
      const links = elements(doc, 'a');
      assert.ok(links.some(link => attr(link, 'href') === '/puzzles'));
      assert.ok(links.some(link => attr(link, 'href') === '/tournaments/new'));
      assert.ok(!links.some(link => attr(link, 'href') === 'https://3d.chesson.me/'));
      assert.ok(labels[friendIndex].includes(resources[lang].translation['home.createInvite']));
    });
    test(`${project}/${lang}: friend confirmation is specific without changing other time dialogs`, () => {
      const props = { isOpen: true, isCreating: false, timeMinutes: 10, incrementSeconds: 0, withAIhints: false, startPositionMode: 'default', customFEN: '', showAdvancedOptions: false };
      const label = resources[lang].translation['home.createInvite'];
      assert.ok(elements(render(RoomTimeModal, { ...props, confirmLabel: label }), 'button').some(button => text(button) === label));
      assert.ok(elements(render(RoomTimeModal, props), 'button').some(button => text(button) === resources[lang].translation['common.create']));
    });
    test(`${project}/${lang}: home landing links preserve explicit friend/bot creation settings`, () => {
      for (const mode of ['friend', 'bot']) {
        const search = `?mode=${mode}&autoStart=1&gameMode=standard&source=home-landing&timeMinutes=${mode === 'bot' ? 30 : 10}&incrementSeconds=0&botDifficulty=medium&color=white`;
        const settings = mode === 'bot' ? parseBotGameSettings(search) : parseFriendGameSettings(search);
        assert.equal(settings.vsBot, mode === 'bot');
        assert.equal(settings.timeMinutes, mode === 'bot' ? 30 : 10);
      }
    });
  }
}

