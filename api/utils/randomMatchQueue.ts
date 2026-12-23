export type RandomMatchTimeControl = { timeMinutes: number; incrementSeconds: number };

type Waiting = { participantId: string; connectionId?: string; lastSeen: number };
type Match = { roomId: string; createdAt: number; key: string };

// A connected player can wait indefinitely. Only missing heartbeats expire.
const DISCONNECTED_MS = 15_000;
const ASSIGNMENT_MS = 10 * 60_000;

export class RandomMatchQueue {
  private waiting = new Map<string, Waiting>();
  private assignments = new Map<string, Match>();

  constructor(
    private createRoom: (control: RandomMatchTimeControl) => string,
    private roomOpen: (roomId: string) => boolean,
    private now = () => performance.now(),
  ) {}

  cleanup() {
    const now = this.now();
    for (const [key, entry] of this.waiting) {
      if (now - entry.lastSeen >= DISCONNECTED_MS) this.waiting.delete(key);
    }
    for (const [id, match] of this.assignments) {
      if (now - match.createdAt >= ASSIGNMENT_MS || !this.roomOpen(match.roomId)) this.assignments.delete(id);
    }
  }

  leave(participantId: string, connectionId?: string) {
    // A delayed pagehide from the old tab must not cancel a refreshed search.
    for (const [key, entry] of this.waiting) {
      if (entry.participantId === participantId && entry.connectionId === connectionId) this.waiting.delete(key);
    }
    // A room already assigned to both players takes priority over a late leave.
  }

  get size() {
    return this.waiting.size;
  }

  status(timeControl: RandomMatchTimeControl, participantId?: string, connectionId?: string) {
    this.cleanup();
    const key = this.key(timeControl);
    const match = participantId ? this.assignments.get(participantId) : undefined;
    const roomId = match?.key === key ? match.roomId : undefined;
    const entry = this.waiting.get(key);
    const waiting = entry && entry.participantId === participantId;
    if (waiting && entry.connectionId === connectionId) entry.lastSeen = this.now();
    return {
      success: true,
      status: roomId ? 'matched' : waiting ? 'waiting' : 'idle',
      roomId,
      queueCountForTimeControl: Number(this.waiting.has(key)),
      totalPlayersInRandomQueue: this.size,
      timeControl,
    };
  }

  // Keep the entire pairing synchronous. Only one player can wait per control.
  join(control: RandomMatchTimeControl, participantId: string, connectionId?: string): boolean {
    this.cleanup();
    const key = this.key(control);
    if (this.assignments.get(participantId)?.key === key) return false;
    const opponent = this.waiting.get(key);
    if (opponent?.participantId === participantId) {
      opponent.lastSeen = this.now();
      opponent.connectionId = connectionId;
      return false;
    }
    for (const [previous, entry] of this.waiting) {
      if (entry.participantId === participantId) this.waiting.delete(previous);
    }
    this.assignments.delete(participantId);
    if (opponent) {
      const match = { roomId: this.createRoom(control), createdAt: this.now(), key };
      this.waiting.delete(key);
      this.assignments.set(opponent.participantId, match);
      this.assignments.set(participantId, match);
    } else {
      this.waiting.set(key, { participantId, connectionId, lastSeen: this.now() });
    }
    return true;
  }

  private key(control: RandomMatchTimeControl) {
    return control.timeMinutes + '+' + control.incrementSeconds;
  }
}
