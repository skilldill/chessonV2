import { model, Schema, type Types } from 'mongoose';

const schema = new Schema({
  _id: { type: String, required: true },
  score: { type: Number, required: true, min: 0, max: 100 },
  seconds: { type: Number, required: true, enum: [10, 20, 30] },
  increment: { type: Number, required: true, enum: [0, 1, 2, 3, 5, 10] },
  puzzleIds: {
    type: [Schema.Types.ObjectId],
    required: true,
    validate: (ids: Types.ObjectId[]) => ids.length === 100 && new Set(ids.map(String)).size === 100,
  },
  expiresAt: { type: Date, required: true, expires: 0 },
}, { versionKey: false });

export const PuzzleChallenge = model('PuzzleChallenge', schema);
