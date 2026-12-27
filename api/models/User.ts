import mongoose, { Schema, Document } from 'mongoose';
import type { SignupConsent } from '../utils/signupConsent';

export interface IAppearance {
  chessboardTheme?: string;
}

export interface IUser extends Document {
  login: string;
  password: string;
  email: string;
  signupConsent?: SignupConsent;
  name?: string;
  avatar?: string;
  appearance?: IAppearance;
  timedRecords?: { s10?: number; s20?: number; s30?: number };
  emailVerified: boolean;
  isBlocked: boolean;
  blockedReason?: string;
  blockedAt?: Date;
  emailVerificationToken?: string;
  resetPasswordToken?: string;
  resetPasswordExpires?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const UserSchema = new Schema<IUser>(
  {
    login: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      index: true
    },
    password: {
      type: String,
      required: true
    },
    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      index: true
    },
    signupConsent: {
      type: new Schema<SignupConsent>({
        acceptedAt: { type: Date, required: true },
        version: { type: String, required: true },
        language: { type: String, enum: ['ru', 'en'], required: true },
      }, { _id: false }),
      immutable: true,
      select: false,
    },
    name: {
      type: String,
      default: undefined,
      trim: true
    },
    avatar: {
      type: String,
      default: '0'
    },
    appearance: {
      type: Schema.Types.Mixed,
      default: () => ({ chessboardTheme: 'default' })
    },
    timedRecords: {
      type: new Schema({ s10: Number, s20: Number, s30: Number }, { _id: false }),
      select: false,
    },
    emailVerified: {
      type: Boolean,
      default: false
    },
    isBlocked: {
      type: Boolean,
      default: false,
      index: true
    },
    blockedReason: {
      type: String,
      default: null
    },
    blockedAt: {
      type: Date,
      default: null
    },
    emailVerificationToken: {
      type: String,
      default: null
    },
    resetPasswordToken: {
      type: String,
      default: null
    },
    resetPasswordExpires: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: true
  }
);

export const User = mongoose.model<IUser>('User', UserSchema);
