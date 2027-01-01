// Build client and mobile, then run node --test scripts/check-watch-motion.mjs.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const { chromium } = createRequire(new URL('client/package.json', root))('playwright');
const { Chess } = createRequire(new URL('api/package.json', root))('chess.js');
const coords = square => [square.charCodeAt(0) - 97, 8 - Number(square[1])];
const pieces = { p: 'pawn', r: 'rook', n: 'knight', b: 'bishop', q: 'queen', k: 'king' };

for (const app of ['client', 'mobile']) {
  test(app + ' animates only consecutive spectator moves', async t => {
    const browser = await chromium.launch();
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: { width: app === 'client' ? 1280 : 390, height: 844 } });
    page.setDefaultTimeout(4000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const origin = 'https://chesson.test';
    const dist = new URL(app + '/dist/', root);
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { success: false } });
      if (url.origin !== origin) return route.abort();
      const file = route.request().isNavigationRequest() ? 'index.html' : url.pathname.slice(1);
      return route.fulfill({ path: fileURLToPath(new URL(file, dist)) });
    });

    const board = new Chess();
    const history = [];
    function play(san) {
      const move = board.move(san);
      history.push({
        from: coords(move.from), to: coords(move.to), FEN: board.fen(),
        figure: { type: pieces[move.piece], color: move.color === 'w' ? 'white' : 'black' },
      });
    }
    let socket;
    let connections = 0;
    let onResume;
    function send(type) {
      socket.send(JSON.stringify({ type, moveData: history.at(-1), gameState: {
        isSpectator: true, gameStarted: true, currentFEN: board.fen(),
        currentPlayer: board.turn() === 'w' ? 'white' : 'black', moveHistory: history,
      } }));
    }
    play('e4');
    await page.routeWebSocket('**/*', ws => {
      assert.equal(new URL(ws.url()).pathname, '/ws/watch');
      socket = ws;
      connections++;
      if (onResume) onResume();
      else send('connection');
    });
    await page.goto(origin + '/game/demo?watch=1');
    // Observe the actual position transitions on the chess pieces, not the move labels.
    const figure = 'main div[style*="transition"][style*="left:"][style*="top:"]';
    await page.locator(figure).first().waitFor();
    await page.evaluate(selector => {
      window.slides = [];
      document.addEventListener('transitionend', event => {
        if (event.target.matches(selector) && ['left', 'top'].includes(event.propertyName)) {
          const { left, top, width } = event.target.style;
          window.slides.push([parseFloat(left) / parseFloat(width), parseFloat(top) / parseFloat(width)]);
        }
      });
    }, figure);
    const locations = () => page.locator(figure).evaluateAll(nodes => nodes.map(({ style }) => [
      parseFloat(style.left) / parseFloat(style.width), parseFloat(style.top) / parseFloat(style.width),
    ]).filter(([x]) => x >= 0 && x < 8).sort());
    async function checkBoard() {
      const expected = board.board().flat().filter(Boolean).map(piece => coords(piece.square)).sort();
      assert.deepEqual(await locations(), expected);
    }
    async function slide(san) {
      await page.evaluate(() => { window.slides = []; });
      play(san);
      send('move');
      await page.waitForFunction(([x, y]) => window.slides.some(([a, b]) => a === x && b === y), history.at(-1).to);
      await checkBoard();
    }
    await checkBoard();
    await slide('d5');
    await slide('exd5');
    await page.evaluate(() => { window.slides = []; });
    send('reconnection');
    socket.send(JSON.stringify({ type: 'timerTick', timer: { whiteTime: 123, blackTime: 124 } }));
    await page.getByText('02:03').waitFor();
    play('Qxd5');
    play('Nc3');
    send('reconnection');
    await page.getByText('b1–c3').waitFor();
    await page.waitForTimeout(250);
    await checkBoard();
    assert.deepEqual(await page.evaluate(() => window.slides), []);
    await slide('Qd8');

    // The next event itself can be a move with multiple missing half-moves.
    await page.evaluate(() => { window.slides = []; });
    for (const move of ['Nf3', 'Nf6', 'd4']) play(move);
    send('move');
    await page.getByText('d2–d4').waitFor();
    await page.waitForTimeout(250);
    await checkBoard();
    assert.deepEqual(await page.evaluate(() => window.slides), []);
    await slide('e6');

    // Simulate a screen lock with the original socket still open. Keep one
    // update in flight and miss two more. No subsequent move is needed to resync.
    const visibility = hidden => page.evaluate(value => {
      Object.defineProperty(document, 'hidden', { value, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
    await page.evaluate(() => { window.slides = []; });
    await visibility(true);
    play('Bc4');
    send('move');
    play('Be7');
    play('O-O');
    const resumed = new Promise(resolve => { onResume = resolve; });
    await visibility(false);
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
    await Promise.race([resumed, page.waitForTimeout(2000)]);
    assert.equal(connections, 2);
    assert.equal(await page.locator(figure).count(), 0);
    onResume = undefined;
    send('connection');
    await page.getByText('e1–g1').waitFor();
    await page.locator(figure).first().waitFor();
    await checkBoard();
    assert.deepEqual(await page.evaluate(() => window.slides), []);
    await slide('O-O');

    while (history.length > 1) { history.pop(); board.undo(); }
    send('move');
    await page.getByText('e2–e4').waitFor();
    await checkBoard();
    await slide('e5');
    for (const move of ['Nf3', 'Nc6', 'Bc4', 'Bc5', 'O-O']) await slide(move);

    function setup(fen) {
      board.load(fen);
      history.length = 0;
      send('reconnection');
    }
    setup('7k/P7/8/8/8/8/8/7K w - - 0 1');
    await page.waitForFunction(selector => document.querySelectorAll(selector).length === 3, figure);
    await slide('a8=Q+');
    setup('7k/3p4/8/4P3/8/8/8/7K b - - 0 1');
    await page.waitForFunction(selector => document.querySelectorAll(selector).length === 4, figure);
    await slide('d5');
    await slide('exd6');
    // Joining after the double step must also remove the captured pawn.
    setup('7k/8/8/3pP3/8/8/8/7K w - d6 0 2');
    await page.getByText('e5–d6').waitFor({ state: 'detached' });
    await page.waitForFunction(selector => document.querySelectorAll(selector).length === 4, figure);
    await checkBoard();
    play('exd6');
    send('move');
    await page.waitForFunction(selector => document.querySelectorAll(selector).length === 3, figure);
    await checkBoard();
    assert.deepEqual(errors, []);
  });
}
