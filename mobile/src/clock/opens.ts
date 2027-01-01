import { API_PREFIX } from '../constants/api';

const prefix = 'chesson:clock-open:';
const batchSize = 100;
type Opening = { id: string; date: string };

function moscowDay() {
  return new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10);
}

async function send(openings: Opening[]) {
  for (let i = 0; i < openings.length; i += batchSize) {
    const events = openings.slice(i, i + batchSize);
    const response = await fetch(API_PREFIX + '/clock/opens', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'omit',
      keepalive: true,
      body: JSON.stringify({ events }),
    });
    if (!response.ok || (await response.json()).success !== true) return;
    // A different tab may have recorded another opening while this request was in flight.
    for (const { id } of events) localStorage.removeItem(prefix + id);
  }
}

// Called once per document load. No reconnect listeners, polling or background retries.
export async function syncClockOpens(openedClock = false) {
  const today = moscowDay();
  let pending: Opening[] = [];
  let current: Opening | undefined;
  try {
    if (openedClock) {
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      const id = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
      current = { id, date: today };
      localStorage.setItem(prefix + id, today);
    }
    if (!navigator.onLine) return;
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix)) continue;
      const id = key.slice(prefix.length);
      const date = localStorage.getItem(key);
      if (/^[0-9a-f]{32}$/.test(id) && date && /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= today
        && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().startsWith(date)) {
        pending.push({ id, date });
      }
    }
  } catch {
    // When storage is unavailable, the current opening can still be sent online.
    if (!current || !navigator.onLine) return;
    pending = [current];
  }
  try {
    await send(pending);
  } catch { /* Leave unconfirmed events for the next launch. */ }
}
