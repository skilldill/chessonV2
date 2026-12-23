import { expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { countQuickPlayAttempts, recordQuickPlayAttempt } from '../models/QuickPlayAttempt';

const port = Number(process.env.GAME_PRIVACY_TEST_PORT);
test.skipIf(!port || process.env.WITHOUT_MONGO === 'true')('quick play counts anonymous attempts once across reloads', async () => {
  const name = 'chesson_test_' + new mongoose.Types.ObjectId();
  await mongoose.connect(`mongodb://127.0.0.1:${port}/${name}`, { serverSelectionTimeoutMS: 2000 });
  try {
    expect(await countQuickPlayAttempts()).toBe(0);
    const id = randomUUID().replaceAll('-', '');
    await recordQuickPlayAttempt(id);
    await recordQuickPlayAttempt(id);
    expect(await countQuickPlayAttempts()).toBe(1);
    await recordQuickPlayAttempt(randomUUID().replaceAll('-', ''));
    expect(await countQuickPlayAttempts()).toBe(2);
  } finally {
    if (mongoose.connection.name === name) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});
