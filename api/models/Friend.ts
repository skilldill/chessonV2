import { model, Schema } from 'mongoose';

// One document per unordered pair, including pending requests.
const friendship = new Schema({
  _id: { type: String, required: true },
  from: { type: String, required: true, index: true },
  to: { type: String, required: true, index: true },
  accepted: { type: Boolean, default: false, required: true },
}, { timestamps: true, versionKey: false });

const invitation = new Schema({
  from: { type: String, required: true, index: true },
  to: { type: String, required: true },
  kind: { type: String, required: true, enum: ['game', 'challenge', 'analysis', 'watch', 'tournament', 'broadcast'] },
  target: { type: String, required: true },
  details: String,
  expiresAt: { type: Date, required: true, expires: 0 },
}, { timestamps: true, versionKey: false });
invitation.index({ to: 1, createdAt: -1 });
invitation.index({ to: 1, from: 1, kind: 1, target: 1 }, { unique: true });

export const Friendship = model('Friendship', friendship);
export const FriendInvite = model('FriendInvite', invitation);
