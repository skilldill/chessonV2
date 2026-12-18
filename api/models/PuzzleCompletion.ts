import mongoose, { Schema } from 'mongoose';

const puzzleCompletionSchema = new Schema({
  _id: { type: String, required: true },
  puzzleId: { type: Schema.Types.ObjectId, ref: 'Puzzle', required: true },
  solvedAt: { type: Date, required: true, index: true },
});

export const PuzzleCompletion = mongoose.model('PuzzleCompletion', puzzleCompletionSchema);
