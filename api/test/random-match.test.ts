import { describe, expect, it } from 'bun:test';
import { RandomMatchQueue } from '../utils/randomMatchQueue';

const rapid = { timeMinutes: 10, incrementSeconds: 0 };
const blitz = { timeMinutes: 3, incrementSeconds: 2 };

function fixture() {
  let now = 0;
  let rooms = 0;
  const closed = new Set<string>();
  const queue = new RandomMatchQueue(() => 'room-' + ++rooms, roomId => !closed.has(roomId), () => now);
  return { queue, closed, tick: (ms: number) => { now += ms; }, rooms: () => rooms };
}

describe('quick play', () => {
  it('keeps waiting through heartbeats and creates a single human game after a long wait', () => {
    const { queue, tick, rooms } = fixture();
    expect(queue.join(rapid, 'guest:a')).toBe(true);
    for (let i = 0; i < 120; i++) {
      tick(10_000);
      expect(queue.status(rapid, 'guest:a').status).toBe('waiting');
    }
    expect(rooms()).toBe(0);
    expect(queue.join(rapid, 'guest:a')).toBe(false);
    expect(queue.join(rapid, 'user:b')).toBe(true);
    expect(queue.status(rapid, 'guest:a').roomId).toBe('room-1');
    expect(queue.status(rapid, 'user:b').roomId).toBe('room-1');
    expect(queue.size).toBe(0);
    expect(queue.join(rapid, 'user:b')).toBe(false);
    expect(rooms()).toBe(1);
  });

  it('expires only disconnected searches, even when other people read queue status', () => {
    const { queue, tick, rooms } = fixture();
    queue.join(rapid, 'guest:a', 'tab-a');
    tick(10_000);
    queue.status(rapid);
    queue.status(rapid, 'guest:a', 'old-tab');
    tick(6_000);
    queue.join(rapid, 'guest:b', 'tab-b');
    expect(rooms()).toBe(0);
    expect(queue.status(rapid, 'guest:a').status).toBe('idle');
    expect(queue.status(rapid, 'guest:b', 'tab-b').status).toBe('waiting');
  });

  it('distinguishes a retry from a new attempt and isolates time controls', () => {
    const { queue, closed } = fixture();
    expect(queue.join(rapid, 'a', 'old')).toBe(true);
    expect(queue.join(rapid, 'a', 'new')).toBe(false);
    queue.leave('a', 'old');
    queue.join(blitz, 'b');
    expect(queue.size).toBe(2);
    queue.leave('a', 'new');
    expect(queue.status(rapid, 'a').status).toBe('idle');
    expect(queue.join(rapid, 'a')).toBe(true);
    expect(queue.join(rapid, 'b')).toBe(true);
    expect(queue.size).toBe(0);
    closed.add('room-1');
    expect(queue.join(rapid, 'a')).toBe(true);
    expect(queue.status(rapid, 'b').status).toBe('idle');
  });
});
