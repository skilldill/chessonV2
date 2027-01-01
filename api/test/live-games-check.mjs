// Run against an isolated API: WITHOUT_MONGO=true ADMIN_SECRET_VALUE=live-test PORT=43192 bun --preload ./test/friend-game-api.preload.ts index.ts
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';

const api = 'http://127.0.0.1:43192/api';
const roomId = crypto.randomUUID();
const sockets = [];
async function games(id = roomId) {
    const response = await fetch(api + '/admin/games/live', { headers: { 'x-admin-secret': 'live-test' } });
    assert.equal(response.status, 200);
    return (await response.json()).games.filter(game => game.roomId === id);
}
function connect(name, id = roomId) {
    const path = name ? 'room' : 'watch';
    const query = name ? '&userName=' + name + '&clientId=' + name + '&avatar=0' : '';
    const socket = new WebSocket('ws://127.0.0.1:43192/ws/' + path + '?roomId=' + id + query);
    sockets.push(socket);
    const messages = [];
    socket.onmessage = event => messages.push(JSON.parse(event.data));
    return {
        close: () => socket.close(),
        send: data => socket.send(JSON.stringify(data)),
        async receive(type) {
            for (let i = 0; i < 150; i++) {
                const index = messages.findIndex(msg => msg.type === type);
                if (index >= 0) return messages.splice(index, 1)[0];
                await wait(20);
            }
            throw new Error('Missing ' + type + ' for ' + (name || 'viewer') + ', received ' + messages.map(m => m.type));
        },
    };
}

try {
    assert.equal((await fetch(api + '/admin/games/live')).status, 401);
    await connect().receive('roomExpired');
    assert.equal((await fetch(api + '/rooms/' + roomId).then(r => r.json())).success, false);
    const first = connect('Alpha');
    const { userColor } = await first.receive('connection');
    await connect().receive('roomExpired');
    assert.equal((await games()).length, 0);
    const second = connect('Beta');
    await first.receive('gameStart');
    const [white, black] = userColor === 'white' ? [first, second] : [second, first];
    const watcher = connect();
    const { gameState } = await watcher.receive('connection');
    assert.equal(gameState.isSpectator, true);
    assert.equal(gameState.spectatorPaused, false);
    assert.equal(gameState.player.color, 'white');
    assert.equal(gameState.opponent.color, 'black');
    const third = connect('Third');
    assert.equal((await third.receive('connection')).gameState.isSpectator, true);
    const [game] = await games();
    assert.equal(game.spectators, 2);
    assert.equal(game.white, gameState.player.userName);
    assert.equal(game.black, gameState.opponent.userName);
    watcher.send({ type: 'resign' });
    third.send({ type: 'resign' });
    await watcher.receive('timerTick');
    third.close();
    white.send({ type: 'move', moveData: { from: [4, 6], to: [4, 4], figure: { type: 'pawn', color: 'white' }, FEN: '' } });
    const moved = await watcher.receive('move');
    assert.equal(moved.gameState.currentPlayer, 'black');
    assert.equal(moved.gameState.currentFEN, (await black.receive('move')).gameState.currentFEN);
    assert.equal((await games())[0].ply, 1);
    black.close();
    const paused = (await watcher.receive('reconnection')).gameState;
    assert.equal(paused.spectatorPaused, true);
    await wait(1200);
    const snapshot = await fetch(api + '/rooms/' + roomId).then(r => r.json());
    assert.deepEqual(snapshot.gameState.timer, paused.timer);
    assert.equal((await games()).length, 0);
    const returning = connect(game.black);
    assert.equal((await returning.receive('reconnection')).userColor, 'black');
    assert.equal((await watcher.receive('reconnection')).gameState.spectatorPaused, false);
    assert.equal((await games())[0].spectators, 1);
    returning.send({ type: 'resign' });
    assert.equal((await watcher.receive('gameResult')).gameState.gameResult.winColor, 'white');
    assert.equal((await games()).length, 0);
    await connect().receive('roomExpired');
    for (const color of ['white', 'black']) {
        const { roomId: botRoom } = await fetch(api + '/rooms', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ vsBot: true, color, botName: 'Bot' }),
        }).then(r => r.json());
        const human = connect('Human', botRoom);
        await human.receive('gameStart');
        const viewer = connect(undefined, botRoom);
        const snapshot = (await viewer.receive('connection')).gameState;
        assert.equal(snapshot.player.userName, color === 'white' ? 'Human' : 'Bot');
        assert.equal(snapshot.opponent.userName, color === 'black' ? 'Human' : 'Bot');
        assert.equal((await games(botRoom))[0].startedVia, 'selectedBot');
        human.close();
        await viewer.receive('reconnection');
        assert.equal((await games(botRoom)).length, 0);
        viewer.close();
    }
    console.log('Live game lifecycle and both bot colors passed');
} finally {
    sockets.forEach(socket => socket.close());
}
