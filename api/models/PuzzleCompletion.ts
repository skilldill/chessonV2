import mongoose, { Schema } from 'mongoose';

const puzzleCompletionSchema = new Schema({
  _id: { type: String, required: true },
  puzzleId: { type: Schema.Types.ObjectId, ref: 'Puzzle', required: true },
  userId: { type: Schema.Types.ObjectId, ref: 'User' },
  clean: Boolean,
  difficulty: { type: String, enum: ['easy', 'medium', 'hard'] },
  solvedAt: { type: Date, required: true, index: true },
});

puzzleCompletionSchema.index({ userId: 1, solvedAt: -1 }, { partialFilterExpression: { userId: { $exists: true } } });

export const PuzzleCompletion = mongoose.model('PuzzleCompletion', puzzleCompletionSchema);
