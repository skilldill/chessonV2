import mongoose, { Schema } from 'mongoose';
import { randomUUID } from 'node:crypto';

// One opaque ID per search, independent of the account, device and game.
// A reload or a reconnect repeats the same ID, even after an API restart.
const Attempt = mongoose.model('QuickPlayAttempt', new Schema({
  _id: { type: String, required: true },
}, { versionKey: false }));

const localAttempts = new Set<string>();

export async function recordQuickPlayAttempt(rawId: unknown) {
  const id = typeof rawId === 'string' && /^[a-f0-9]{32}$/i.test(rawId) ? rawId : randomUUID();
  if (process.env.WITHOUT_MONGO === 'true') {
    localAttempts.add(id);
    return;
  }
  await Attempt.updateOne({ _id: id }, { $setOnInsert: { _id: id } }, { upsert: true });
}

export async function countQuickPlayAttempts() {
  if (process.env.WITHOUT_MONGO === 'true') return localAttempts.size;
  return Attempt.countDocuments();
}
