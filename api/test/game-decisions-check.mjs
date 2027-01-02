// Start the isolated API as in live-games-check.mjs. The grace period is tested in real time.
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';

const sockets = [];
function connect(roomId, name) {
    const path = name ? 'room' : 'watch';
    const query = name ? '&userName=' + name + '&clientId=' + name + '&avatar=0' : '';
    const socket = new WebSocket('ws://127.0.0.1:43192/ws/' + path + '?roomId=' + roomId + query);
    sockets.push(socket);
    const messages = [];
    socket.onmessage = event => messages.push(JSON.parse(event.data));
    return {
        close: () => socket.close(),
        send: data => socket.send(JSON.stringify(data)),
        async receive(type, timeout = 3000, match = () => true) {
            const end = Date.now() + timeout;
            do {
                const index = messages.findIndex(msg => msg.type === type && match(msg));
                if (index >= 0) return messages.splice(index, 1)[0];
                await wait(20);
            } while (Date.now() < end);
            throw new Error('Missing ' + type + ' for ' + (name || 'viewer') + ', received ' + messages.map(m => m.type));
        },
    };
}

async function start() {
    const id = crypto.randomUUID();
    const a = connect(id, 'Alpha');
    const { userColor } = await a.receive('connection');
    const b = connect(id, 'Beta');
    await a.receive('gameStart');
    return { a, b, id, userColor };
}

async function drawAndLeave() {
    const { a, b, userColor } = await start();
    a.send({ type: 'drawOffer', action: 'offer' });
    await b.receive('drawOffer');
    b.send({ type: 'drawOffer', action: 'decline' });
    await a.receive('drawDeclined');
    b.send({ type: 'resign', leave: true });
    const result = await a.receive('gameResult');
    assert.deepEqual(result.gameResult, { resultType: 'resignation', reason: 'leave', winColor: userColor });
    assert.deepEqual(result.gameState.gameResult, result.gameResult);
    assert.equal(result.gameState.gameEnded, true);
    assert.equal(result.gameState.rematch, undefined);
}

async function rematch() {
    const rooms = 'http://127.0.0.1:43192/api/rooms';
    const { roomId } = await fetch(rooms, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ whiteTimer: 90, blackTimer: 180, increment: 3, color: 'white', withAIhints: true }),
    }).then(r => r.json());
    const a = connect(roomId, 'Alpha');
    await a.receive('connection');
    const b = connect(roomId, 'Beta');
    await a.receive('gameStart');
    const viewer = connect(roomId);
    await viewer.receive('connection');
    const send = (player, action, offerId) => player.send({ type: 'rematch', action, offerId });
    const update = async (player, status) => (await player.receive('rematchUpdate', 3000,
        msg => msg.rematch?.status === status)).rematch;
    send(a, 'offer');
    b.send({ type: 'resign' });
    assert.equal((await a.receive('gameResult')).gameState.rematch.status, 'ready');
    assert.equal((await viewer.receive('gameResult')).gameState.rematch, undefined);
    send(a, 'offer');
    const initial = await update(b, 'received');
    send(a, 'accept', initial.offerId);
    send(viewer, 'accept', initial.offerId);
    send(a, 'cancel', initial.offerId);
    await update(b, 'ready');
    send(a, 'offer');
    const second = await update(b, 'received');
    assert.notEqual(initial.offerId, second.offerId);
    send(b, 'accept', initial.offerId);
    send(b, 'decline', second.offerId);
    await update(a, 'declined');

    send(b, 'offer');
    const pending = await update(a, 'received');
    b.close();
    await update(a, undefined);
    const returning = connect(roomId, 'Beta');
    assert.equal((await returning.receive('reconnection')).gameState.rematch.status, 'ready');
    send(a, 'accept', pending.offerId);
    send(returning, 'offer');
    const final = await update(a, 'received');
    send(a, 'accept', final.offerId);
    send(a, 'accept', final.offerId);
    const next = (await a.receive('rematchStart')).roomId;
    assert.equal((await returning.receive('rematchStart')).roomId, next);
    assert.notEqual(next, roomId);
    assert.equal((await fetch(rooms + '/' + roomId).then(r => r.json())).gameState.gameEnded, true);
    assert.equal((await connect(next, 'Visitor').receive('connection')).gameState.isSpectator, true);
    const white = connect(next, 'Beta');
    assert.equal((await white.receive('connection')).userColor, 'white');
    const black = connect(next, 'Alpha');
    assert.equal((await black.receive('connection')).userColor, 'black');
    const { gameState } = await black.receive('gameStart');
    assert.deepEqual(gameState.moveHistory, []);
    assert.equal(gameState.gameEnded, false);
    assert.equal(gameState.withAIhints, true);
    assert.equal(gameState.timer.whiteTime, 180);
    assert.equal(gameState.timer.blackTime, 90);
    assert.equal(gameState.timer.whiteIncrement, 3);
    white.send({ type: 'drawOffer', action: 'offer' });
    await black.receive('drawOffer');
    black.send({ type: 'drawOffer', action: 'accept' });
    assert.equal((await white.receive('gameResult')).gameState.rematch.status, 'ready');
}

async function drawWhileReconnecting() {
    const { a, b, id } = await start();
    const viewer = connect(id);
    await viewer.receive('connection');
    a.send({ type: 'drawOffer', action: 'offer' });
    await b.receive('drawOffer');
    a.close();
    await viewer.receive('reconnection');
    b.send({ type: 'drawOffer', action: 'decline' });
    await b.receive(undefined, 3000, msg => msg.message === 'Draw offer declined');
    const returning = connect(id, 'Alpha');
    await returning.receive('drawDeclined');
    b.send({ type: 'drawOffer', action: 'offer' });
    await returning.receive('drawOffer');
    returning.send({ type: 'drawOffer', action: 'accept' });
    assert.deepEqual((await b.receive('gameResult')).gameResult, { resultType: 'draw' });
}

async function absence(outcome) {
    const { a, b, id, userColor } = await start();
    const viewer = connect(id);
    await viewer.receive('connection');
    b.close();
    await viewer.receive('reconnection');
    a.send({ type: 'absenceClaim', outcome: 'win', since: Date.now() - 30000 });
    await a.receive('claimUnavailable');
    const tick = await a.receive('timerTick', 24000, msg => msg.claimableSince !== undefined);
    const since = tick.claimableSince;
    assert.ok(tick.time - since >= 20000);
    const claim = { type: 'absenceClaim', outcome: outcome === 'draw' ? 'draw' : 'win', since };
    viewer.send(claim);
    a.send({ ...claim, since: since - 1 });
    await a.receive('claimUnavailable');

    if (outcome === 'return') {
        const returning = connect(id, 'Beta');
        await returning.receive('reconnection');
        await a.receive('opponentReturned');
        a.send(claim);
        await a.receive('claimUnavailable');
        returning.send({ type: 'resign' });
        assert.deepEqual((await a.receive('gameResult')).gameResult, { resultType: 'resignation', winColor: userColor });
        return;
    }
    a.send(claim);
    const expected = outcome === 'win'
        ? { resultType: 'resignation', winColor: userColor, reason: 'disconnect' }
        : { resultType: 'draw', reason: 'disconnect' };
    for (const recipient of [a, viewer]) {
        assert.deepEqual((await recipient.receive('gameResult')).gameState.gameResult, expected);
    }
}

try {
    await Promise.all([rematch(), drawAndLeave(), drawWhileReconnecting(), absence('win'), absence('draw'), absence('return')]);
    console.log('Rematch, draw decline, voluntary leave, absence choices and reconnection passed');
} finally {
    sockets.forEach(socket => socket.close());
}
