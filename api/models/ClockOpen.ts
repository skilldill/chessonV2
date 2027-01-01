import mongoose, { Schema } from 'mongoose';
import { getDailyStatsRange, type StatsPeriod } from '../utils/adminGameStats';

type ClockOpen = { id: string; date: string };

// One ID per opening, never reused as a player or device ID. Only the Moscow day is needed.
const ClockOpenModel = mongoose.model('ClockOpen', new Schema({
  _id: { type: String, required: true },
  date: { type: String, required: true, index: true },
}, { versionKey: false }));

const localOpens = new Map<string, string>();

export function isClockBatch(events: unknown, now = new Date()): events is ClockOpen[] {
  if (!Array.isArray(events) || !events.length || events.length > 100) return false;
  const today = new Date(now.getTime() + 3 * 3600000).toISOString().slice(0, 10);
  return events.every(event => {
    const { id, date } = event ?? {};
    if (typeof id !== 'string' || !/^[0-9a-f]{32}$/.test(id)) return false;
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today) return false;
    const day = new Date(date);
    return Number.isFinite(day.getTime()) && day.toISOString().slice(0, 10) === date;
  });
}

export async function recordClockOpens(events: ClockOpen[]) {
  if (process.env.WITHOUT_MONGO === 'true') {
    for (const { id, date } of events) {
      if (!localOpens.has(id)) localOpens.set(id, date);
    }
    return;
  }
  // An interrupted response may cause the same batch to arrive again.
  await ClockOpenModel.bulkWrite(events.map(({ id, date }) => ({
    updateOne: { filter: { _id: id }, update: { $setOnInsert: { date } }, upsert: true },
  })));
}

export async function getDailyClockOpens(period: StatsPeriod, now = new Date()) {
  const { dates } = getDailyStatsRange(period, now);
  const counts = new Map<string, number>();
  if (process.env.WITHOUT_MONGO === 'true') {
    for (const date of localOpens.values()) counts.set(date, (counts.get(date) ?? 0) + 1);
  } else {
    const rows = await ClockOpenModel.aggregate<{ _id: string; count: number }>([
      { $match: { date: { $gte: dates[0], $lte: dates[dates.length - 1] } } },
      { $group: { _id: '$date', count: { $sum: 1 } } },
    ]);
    for (const row of rows) counts.set(row._id, row.count);
  }
  return dates.map(date => ({ date, count: counts.get(date) ?? 0 }));
}
