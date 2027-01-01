import mongoose, { Schema, Document } from 'mongoose';

export const gameStartSources = ['friend', 'selectedBot', 'quickPlay', 'quickPlayBot', 'tournament'] as const;
export type GameStartSource = typeof gameStartSources[number];

export interface IGame extends Document {
  roomId: string;
  whitePlayer?: {
    userId?: mongoose.Types.ObjectId;
    wuid?: string;
    wsClientId?: string;
    userName: string;
    avatar: string;
  };
  blackPlayer?: {
    userId?: mongoose.Types.ObjectId;
    wuid?: string;
    wsClientId?: string;
    userName: string;
    avatar: string;
  };
  initialFEN: string;
  finalFEN: string;
  moveHistory: Array<{
    FEN: string;
    from: [number, number];
    to: [number, number];
    figure: {
      color: "white" | "black";
      type: "pawn" | "bishop" | "knight" | "rook" | "queen" | "king";
    };
  }>;
  result: {
    resultType: "mat" | "pat" | "draw" | "resignation";
    winColor?: "white" | "black";
    reason?: "leave" | "disconnect";
  };
  gameMode?: "standard" | "twoQueens";
  vsBot?: boolean;
  startedVia?: GameStartSource;
  excludedFromAnalysis?: boolean;
  excludedFromPuzzles?: boolean;
  timer?: {
    whiteTime: number;
    blackTime: number;
    whiteIncrement?: number;
    blackIncrement?: number;
    initialWhiteTime: number;
    initialBlackTime: number;
  };
  startedAt: Date;
  endedAt: Date;
  hasMobilePlayer?: boolean; // Есть ли мобильный игрок в игре
  createdAt: Date;
  updatedAt: Date;
}

const GameSchema = new Schema<IGame>(
  {
    roomId: {
      type: String,
      required: true,
      unique: true,
      index: true
    },
    whitePlayer: {
      userId: {
        type: Schema.Types.ObjectId,
        ref: 'User',
        required: false
      },
      wuid: { type: String, select: false },
      wsClientId: { type: String, select: false },
      userName: {
        type: String,
        required: true
      },
      avatar: {
        type: String,
        required: true
      }
    },
    blackPlayer: {
      userId: {
        type: Schema.Types.ObjectId,
        ref: 'User',
        required: false
      },
      wuid: { type: String, select: false },
      wsClientId: { type: String, select: false },
      userName: {
        type: String,
        required: true
      },
      avatar: {
        type: String,
        required: true
      }
    },
    initialFEN: {
      type: String,
      required: true
    },
    finalFEN: {
      type: String,
      required: true
    },
    moveHistory: {
      type: [{
        FEN: {
          type: String,
          required: true
        },
        from: {
          type: [Number],
          required: true
        },
        to: {
          type: [Number],
          required: true
        },
        figure: {
          color: {
            type: String,
            enum: ["white", "black"],
            required: true
          },
          type: {
            type: String,
            enum: ["pawn", "bishop", "knight", "rook", "queen", "king"],
            required: true
          }
        }
      }],
      default: []
    },
    result: {
      resultType: {
        type: String,
        enum: ["mat", "pat", "draw", "resignation"],
        required: true
      },
      reason: { type: String, enum: ["leave", "disconnect"] },
      winColor: {
        type: String,
        enum: ["white", "black"],
        required: false
      }
    },
    gameMode: {
      type: String,
      enum: ["standard", "twoQueens"],
      default: "standard",
      index: true
    },
    vsBot: { type: Boolean },
    startedVia: { type: String, enum: gameStartSources },
    excludedFromAnalysis: {
      type: Boolean,
      default: false,
      index: true
    },
    excludedFromPuzzles: {
      type: Boolean,
      default: false,
      index: true
    },
    timer: {
      whiteTime: Number,
      blackTime: Number,
      whiteIncrement: Number,
      blackIncrement: Number,
      initialWhiteTime: Number,
      initialBlackTime: Number
    },
    startedAt: {
      type: Date,
      required: true
    },
    endedAt: {
      type: Date,
      required: true
    },
    hasMobilePlayer: {
      type: Boolean,
      required: false
    }
  },
  {
    timestamps: true
  }
);

// Индексы для быстрого поиска
GameSchema.index({ 'whitePlayer.userId': 1 });
GameSchema.index({ 'blackPlayer.userId': 1 });
GameSchema.index({ endedAt: -1 });

export const Game = mongoose.model<IGame>('Game', GameSchema);
