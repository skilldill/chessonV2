import { registerFriends, markOnline, markOffline, pruneFriends } from './utils/friends';
import { Elysia, t } from 'elysia';
import { connectDB } from './config/database';
import { ElysiaWS } from 'elysia/ws';
import { v4 as uuidv4 } from 'uuid';
import { INITIAL_FEN, TWO_QUEENS_FEN } from './constants/chess';
import {
  TOURNAMENT_MAX_PLAYERS,
  TOURNAMENT_MAX_ROUNDS,
  TOURNAMENT_NEXT_ROUND_DELAY_SECONDS,
  TOURNAMENT_MAX_COFFEE_BREAK_MINUTES,
  TOURNAMENT_MAX_ROUND_DELAY_SECONDS,
  TOURNAMENT_MIN_COFFEE_BREAK_MINUTES,
  TOURNAMENT_MIN_ROUND_DELAY_SECONDS
} from './constants/tournament';
import { RandomMatchQueue, type RandomMatchTimeControl } from './utils/randomMatchQueue';
import { countQuickPlayAttempts, recordQuickPlayAttempt } from './models/QuickPlayAttempt';
import { User } from './models/User';
import { Game, type GameStartSource } from './models/Game';
import { GameAnalysis } from './models/GameAnalysis';
import { Puzzle, type IPuzzleMoveData, type PuzzleStatus } from './models/Puzzle';
import { PuzzleCompletion } from './models/PuzzleCompletion';
import { Tournament } from './models/Tournament';
import { adminTournamentPagination, adminTournamentSummary, playedTournamentFilter } from './utils/adminTournaments';
import { getDailyGameCounts, isStatsPeriod } from './utils/adminGameStats';
import { getDailyAnalysisCounts } from './utils/adminAnalysisStats';
import { getDailyPlayerCounts, getWeeklyPlayerRetention } from './utils/adminPlayerRetention';
import { DAY, gameFinish, gameStats, gameTimeControl, localDays, puzzleStats, recentPuzzleDays } from './utils/profileStats';
import { getDailyPuzzleCounts } from './utils/adminPuzzleStats';
import { registerFriendshipStats } from './utils/friendshipStats';
import { registerClockStats } from './utils/clockStats';
import { registerPuzzleDeletion } from './utils/adminPuzzleDeletion';
import { registerTimedPuzzles } from './utils/timedPuzzles';
import { hashPassword, comparePassword } from './utils/password';
import { recordSignupConsent } from './utils/signupConsent';
import { deleteUserAndAnonymizeGames, saveFinishedGame } from './utils/gamePrivacy';
import { createToken, verifyToken } from './utils/jwt';
import { sendVerificationEmail, sendPasswordResetEmail, sendTestEmail } from './utils/email';
import { chessBot, type BotDifficulty } from './src/modules/chess-bot';
import { gameAnalysisService } from './src/modules/game-analysis/game-analysis.service';
import { resolveRoomFen } from './src/modules/game-analysis/notation';
import { isPuzzleSolutionPlayable } from './src/modules/puzzle-generator/puzzle-validator';
import mongoose from 'mongoose';
import crypto from 'crypto';
import { RoomCreationRequests, RoomCreationRequestError } from './utils/roomCreationRequests';

// Connect to MongoDB
if (process.env.WITHOUT_MONGO !== 'true') {
  connectDB();
}

const DEFAULT_TIME_SECONDS = 600;

const app = new Elysia();

// Функция для генерации коротких уникальных ID
function generateShortId(): string {
  // Генерируем UUID и берем случайные части для создания короткого ID
  const uuid = uuidv4().replace(/-/g, '');
  
  // Берем части UUID и комбинируем их для создания короткого уникального ID
  const part1 = uuid.substring(0, 8);
  const part2 = uuid.substring(8, 16);
  const part3 = uuid.substring(16, 24);
  
  // Конвертируем каждую часть в base36 и объединяем
  const short1 = parseInt(part1, 16).toString(36);
  const short2 = parseInt(part2, 16).toString(36);
  const short3 = parseInt(part3, 16).toString(36);
  
  // Объединяем и берем первые 8 символов для компактности
  return (short1 + short2 + short3).substring(0, 8);
}

// Функция для назначения случайного цвета игроку
function assignRandomColor(): "white" | "black" {
  const colors: ("white" | "black")[] = ["white", "black"];
  return colors[Math.floor(Math.random() * colors.length)];
}

function normalizePuzzleStatus(value: unknown): PuzzleStatus | null {
  return value === 'draft' || value === 'published' || value === 'rejected' ? value : null;
}

function createImportedPuzzleSourceId(initialFEN: unknown, index: number): string {
  const source = typeof initialFEN === 'string' && initialFEN.trim() ? initialFEN.trim() : `puzzle-${index}`;
  return `import:${crypto.createHash('sha1').update(source).digest('hex').slice(0, 20)}`;
}

type MoveData = {
    FEN: string;
    from: [number, number];
    to: [number, number];
    figure: { 
        color: "white" | "black";
        type: "pawn" | "bishop" | "knight" | "rook" | "queen" | "king";
    };
};

type CursorPosition = {
    x: number;
    y: number;
};

type GameResult = {
    reason?: "leave" | "disconnect";
    resultType: "mat" | "pat" | "draw" | "resignation";
    winColor?: "white" | "black";
};

type DrawOffer = {
    from: string;
    to: string;
    status: "pending" | "accepted" | "declined";
};

type TimerState = {
    whiteTime: number; // время в секундах
    blackTime: number; // время в секундах
    whiteIncrement?: number; // добавка времени за ход в секундах
    blackIncrement?: number; // добавка времени за ход в секундах
    initialWhiteTime: number; // изначальное время белых в секундах
    initialBlackTime: number; // изначальное время черных в секундах
};

type GameMode = "standard" | "twoQueens";

type PlayerInfo = {
    userId: string;
    userName: string;
    avatar: string;
    color: "white" | "black";
};

type RematchState = { status: "ready" | "sent" | "received" | "declined"; offerId?: string };

type GameState = {
    rematch?: RematchState;
    gameType?: "tournament" | "twoQueens";
    gameMode?: GameMode;
    excludedFromAnalysis?: boolean;
    excludedFromPuzzles?: boolean;
    tournamentId?: string;
    isSpectator?: boolean;
    spectatorPaused?: boolean;
    spectatorsCount?: number;
    currentFEN: string;
    moveHistory: MoveData[];
    currentPlayer: "white" | "black";
    currentColor: "white" | "black"; // чей ход
    withAIhints: boolean;
    manualBotRoom?: boolean;
    gameStarted: boolean;
    gameEnded: boolean;
    gameResult?: GameResult;
    drawOffer?: DrawOffer;
    drawOfferCount: { [userId: string]: number };
    timer?: TimerState;
    player?: PlayerInfo;
    opponent?: PlayerInfo;
};

type UserData = {
    userName: string;
    avatar: string;
    clientId?: string;
    wuid?: string;
    ws: ElysiaWS<any, any>;
    isConnected: boolean;
    disconnectedAt?: number;
    pendingDrawDecline?: boolean;
    color?: "white" | "black";
    cursorPosition?: CursorPosition;
    registeredUserId?: mongoose.Types.ObjectId; // ID зарегистрированного пользователя из базы данных
    gameStartedAt?: Date; // Время начала игры для этого пользователя
};

type PersistableGamePlayer = {
    registeredUserId?: mongoose.Types.ObjectId;
    clientId?: string;
    wuid?: string;
    userName: string;
    avatar: string;
};

type Room = {
    rematch?: { id: string; from: string; status: "pending" | "declined" | "accepted" };
    rematchSeats?: { registeredUserId?: string; clientId?: string; color: "white" | "black" }[];
    users: Map<string, UserData>;
    spectators: Map<string, UserData>;
    initialFEN: string;
    startedVia: GameStartSource;
    gameMode?: GameMode;
    excludedFromAnalysis?: boolean;
    excludedFromPuzzles?: boolean;
    gameState: GameState;
    firstPlayerColor?: "white" | "black"; // Цвет для первого подключившегося игрока
    gameStartedAt?: Date; // Время начала игры
    hasMobilePlayer?: boolean; // Есть ли мобильный игрок в комнате
    botSettings?: {
      enabled: boolean;
      difficulty: BotDifficulty;
      color?: "white" | "black";
      moveTimeMs: number;
      name: string;
      avatar: string;
      allowAIhints?: boolean;
    };
    tournament?: {
      tournamentId: string;
      roundNumber: number;
      matchId: string;
    };
};

const rooms = new Map<string, Room>();
const roomCreationRequests = new RoomCreationRequests<ReturnType<typeof createRoomResponse>>();
const roomTimers = new Map<string, NodeJS.Timeout>();
const roomLastActivity = new Map<string, number>(); // Время последней активности комнаты
const userMessageCounts = new Map<string, { count: number, resetAt: number }>(); // Rate limiting для пользователей
const randomMatchQueue = new RandomMatchQueue(
  ({ timeMinutes, incrementSeconds }) => createRoomWithConfig({
    whiteTimer: timeMinutes * 60,
    blackTimer: timeMinutes * 60,
    increment: incrementSeconds,
    forceDisableAIhints: true,
  }, 'quickPlay').roomId,
  roomId => {
    const room = rooms.get(roomId);
    return !!room && !room.gameState.gameEnded;
  },
);
setInterval(() => randomMatchQueue.cleanup(), 5000);
const botMoveInProgressRooms = new Set<string>();
const pendingBotRoomMoves = new Map<string, Promise<string>>();
const tournamentClients = new Map<string, Map<string, ElysiaWS<any, any>>>();
const tournamentStartTimers = new Map<string, NodeJS.Timeout>();

function clearTournamentStartTimer(tournamentId: string) {
  const existingTimer = tournamentStartTimers.get(tournamentId);
  if (!existingTimer) {
    return;
  }

  clearTimeout(existingTimer);
  tournamentStartTimers.delete(tournamentId);
}

// Метрики для мониторинга
const metrics = {
  activeRooms: 0,
  activeConnections: 0,
  totalMessages: 0,
  messagesPerSecond: 0,
  roomsCreated: 0,
  roomsCleaned: 0,
  lastCleanup: Date.now()
};

// Константы для конфигурации
const ROOM_TTL = 24 * 60 * 60 * 1000; // 24 часа без активности
const CLEANUP_INTERVAL = 60 * 60 * 1000; // Проверка каждый час
const RATE_LIMIT_WINDOW = 1000; // 1 секунда
const RATE_LIMIT_MAX_MESSAGES = 100; // Максимум сообщений в секунду
const METRICS_RESET_INTERVAL = 1000; // Сброс счетчика сообщений в секунду каждую секунду
const GUEST_CAT_WORDS = [
  "Mad",
  "Fury",
  "Good",
  "Big",
  "Small",
  "Swift",
  "Lucky",
  "Brave",
  "Calm",
  "Wild",
  "Sharp",
  "Rapid",
  "Bold",
  "Mighty",
  "Sneaky",
  "Quiet",
  "Storm",
  "Silver",
  "Golden",
  "Cosmic"
];
const DEFAULT_ALLOWED_ORIGINS = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5175',
  'http://127.0.0.1:5175'
];
const CORS_ALLOWED_ORIGINS = (process.env.CORS_ALLOWED_ORIGINS || '')
  .split(',')
  .map(origin => origin.trim())
  .filter(Boolean);
const ALLOWED_ORIGINS = CORS_ALLOWED_ORIGINS.length > 0 ? CORS_ALLOWED_ORIGINS : DEFAULT_ALLOWED_ORIGINS;
const CORS_ALLOWED_METHODS = 'GET,POST,PUT,PATCH,DELETE,OPTIONS';
const ANALYSIS_VIEWER_HEADER = 'x-analysis-viewer-id';
const CORS_ALLOWED_HEADERS = `Content-Type, Authorization, x-admin-secret, ${ANALYSIS_VIEWER_HEADER}`;
const ADMIN_SECRET_HEADER = 'x-admin-secret';
const ADMIN_SECRET_VALUE = process.env.ADMIN_SECRET_VALUE || 'local-chesson-admin-secret';
const TOURNAMENT_ADMIN_COOKIE = 'tournamentAdminIds';
const TOURNAMENT_ADMIN_COOKIE_MAX_AGE = 365 * 24 * 60 * 60;
const TOURNAMENT_ADMIN_SECRET = process.env.JWT_SECRET || 'your-secret-key-change-in-production';

function getHeaderValue(headers: unknown, headerName: string): string | undefined {
  if (!headers || typeof headers !== 'object') {
    return undefined;
  }

  const typedHeaders = headers as Record<string, string | undefined>;
  return typedHeaders[headerName] ?? typedHeaders[headerName.toLowerCase()];
}

function hasAdminAccess(headers: unknown): boolean {
  const receivedSecret = getHeaderValue(headers, ADMIN_SECRET_HEADER);
  return receivedSecret === ADMIN_SECRET_VALUE;
}

function getAnalysisViewerKey(headers: unknown): string | undefined {
  const explicitViewerId = getHeaderValue(headers, ANALYSIS_VIEWER_HEADER);
  const forwardedFor = getHeaderValue(headers, 'x-forwarded-for')?.split(',')[0]?.trim();
  const realIp = getHeaderValue(headers, 'x-real-ip');
  const userAgent = getHeaderValue(headers, 'user-agent');
  const source = explicitViewerId
    ? `client:${explicitViewerId.slice(0, 120)}`
    : `${forwardedFor || realIp || 'unknown-ip'}:${userAgent || 'unknown-agent'}`;

  if (!source.trim()) {
    return undefined;
  }

  return crypto.createHash('sha256').update(source).digest('hex');
}

function clearAuthCookie(set: { headers: Record<string, string> }) {
  set.headers['Set-Cookie'] = 'authToken=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0';
}

function appendSetCookie(set: { headers: Record<string, any> }, cookie: string) {
  const existingCookie = set.headers['Set-Cookie'];
  if (!existingCookie) {
    set.headers['Set-Cookie'] = cookie;
    return;
  }

  set.headers['Set-Cookie'] = Array.isArray(existingCookie)
    ? [...existingCookie, cookie]
    : [existingCookie, cookie];
}

function formatAdminUser(user: any, gamesPlayed = 0) {
  return {
    id: (user._id as mongoose.Types.ObjectId).toString(),
    login: user.login,
    email: user.email,
    name: user.name || null,
    avatar: user.avatar || '0',
    emailVerified: user.emailVerified,
    signupConsent: user.signupConsent ?? null,
    isBlocked: Boolean(user.isBlocked),
    blockedReason: user.blockedReason || null,
    blockedAt: user.blockedAt || null,
    gamesPlayed,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt
  };
}

function buildCorsHeaders(origin?: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': CORS_ALLOWED_METHODS,
    'Access-Control-Allow-Headers': CORS_ALLOWED_HEADERS,
    Vary: 'Origin'
  };

  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Credentials'] = 'true';
  }

  return headers;
}

app.onRequest(({ request, headers }) => {
  if (request.method !== 'OPTIONS') {
    return;
  }

  const origin = getHeaderValue(headers, 'origin');
  return new Response(null, {
    status: 204,
    headers: buildCorsHeaders(origin)
  });
});

app.onAfterHandle(({ headers, set }) => {
  const origin = getHeaderValue(headers, 'origin');
  const corsHeaders = buildCorsHeaders(origin);

  for (const [key, value] of Object.entries(corsHeaders)) {
    set.headers[key] = value;
  }
});

function isLiveGame(room: Room): boolean {
  if (!room.gameState.gameStarted || room.gameState.gameEnded) return false;
  const seats = room.botSettings?.enabled ? 1 : 2;
  return room.users.size === seats && Array.from(room.users.values()).every(user =>
    user.isConnected && user.ws.raw.readyState === WebSocket.OPEN
  );
}

const DISCONNECT_GRACE_MS = 20_000;

// The timestamp identifies this particular absence. A later disconnect starts a new grace period.
function claimableSince(room: Room, player: UserData) {
  if (!room.gameState.gameStarted || room.gameState.gameEnded || room.botSettings?.enabled ||
      room.users.size !== 2 || !player.color || !player.isConnected || player.ws.raw.readyState !== WebSocket.OPEN) return;
  const opponent = getPlayerByColor(room, player.color === 'white' ? 'black' : 'white')?.[1];
  if (!opponent || opponent.isConnected || opponent.disconnectedAt === undefined) return;
  const since = Math.max(opponent.disconnectedAt, room.gameStartedAt?.getTime() ?? 0);
  if (Date.now() - since >= DISCONNECT_GRACE_MS) return since;
}

function getOngoingGamesCount(): number {
  let count = 0;

  for (const [, room] of rooms) {
    if (isLiveGame(room)) {
      count++;
    }
  }

  return count;
}

// Функция для проверки rate limit
function checkRateLimit(userId: string): boolean {
  const now = Date.now();
  const limit = userMessageCounts.get(userId);
  
  if (!limit || now > limit.resetAt) {
    userMessageCounts.set(userId, { count: 1, resetAt: now + RATE_LIMIT_WINDOW });
    return true;
  }
  
  if (limit.count > RATE_LIMIT_MAX_MESSAGES) {
    return false;
  }
  
  limit.count++;
  return true;
}

// Функция для очистки неактивных комнат
function cleanupInactiveRooms() {
  roomCreationRequests.cleanup();
  pruneFriends();
  const now = Date.now();
  let cleanedCount = 0;
  
  for (const [roomId, lastActivity] of roomLastActivity) {
    const room = rooms.get(roomId);
    
    // Проверяем TTL
    if (now - lastActivity > ROOM_TTL) {
      // Очищаем таймер если есть
      clearRoomTimer(roomId);
      
      // Закрываем все WebSocket соединения
      if (room) {
        for (const [_, userData] of room.users) {
          if (userData.isConnected && userData.ws) {
            try {
              userData.ws.send({
                system: true,
                message: "Room expired due to inactivity",
                type: "roomExpired"
              });
              userData.ws.close();
            } catch (e) {
              // Игнорируем ошибки при закрытии
            }
          }
        }
        for (const [_, userData] of room.spectators || []) {
          if (userData.isConnected && userData.ws) {
            try {
              userData.ws.send({
                system: true,
                message: "Room expired due to inactivity",
                type: "roomExpired"
              });
              userData.ws.close();
            } catch (e) {
              // Игнорируем ошибки при закрытии
            }
          }
        }
      }
      
      // Удаляем комнату
      rooms.delete(roomId);
      roomLastActivity.delete(roomId);
      cleanedCount++;
    } else if (room) {
      // Проверяем, есть ли активные соединения
      let hasActiveConnections = false;
      for (const [_, userData] of room.users) {
        if (userData.isConnected) {
          hasActiveConnections = true;
          break;
        }
      }
      if (!hasActiveConnections) {
        for (const [_, userData] of room.spectators || []) {
          if (userData.isConnected) {
            hasActiveConnections = true;
            break;
          }
        }
      }
      
      // Если нет активных соединений и игра завершена, можно удалить раньше
      if (!hasActiveConnections && room.gameState.gameEnded) {
        clearRoomTimer(roomId);
        rooms.delete(roomId);
        roomLastActivity.delete(roomId);
        cleanedCount++;
      }
    }
  }
  
  if (cleanedCount > 0) {
    metrics.roomsCleaned += cleanedCount;
    console.log(`Cleaned up ${cleanedCount} inactive rooms`);
  }
  
  metrics.lastCleanup = now;
  updateMetrics();
}

// Функция для обновления метрик
function updateMetrics() {
  let activeConnections = 0;
  let activeRooms = 0;
  
  for (const [_, room] of rooms) {
    let hasActiveUsers = false;
    for (const [_, userData] of room.users) {
      if (userData.isConnected) {
        activeConnections++;
        hasActiveUsers = true;
      }
    }
    for (const [_, userData] of room.spectators || []) {
      if (userData.isConnected) {
        activeConnections++;
        hasActiveUsers = true;
      }
    }
    if (hasActiveUsers) {
      activeRooms++;
    }
  }
  
  metrics.activeRooms = activeRooms;
  metrics.activeConnections = activeConnections;
}

// Функция для обновления времени последней активности комнаты
function updateRoomActivity(roomId: string) {
  roomLastActivity.set(roomId, Date.now());
}

// Функция для сохранения игры в базу данных
async function saveGameToDatabase(room: Room, roomId: string) {
  try {
    // Проверяем, что игра завершена и началась
    if (!room.gameState.gameStarted || !room.gameState.gameEnded || !room.gameState.gameResult) {
      return;
    }

    // Находим игроков. В bot-комнатах второй игрок не лежит в room.users,
    // поэтому недостающую сторону подставляем из botSettings.
    let whitePlayer: PersistableGamePlayer | null = null;
    let blackPlayer: PersistableGamePlayer | null = null;

    for (const [_, userData] of room.users) {
      if (userData.color === "white") {
        whitePlayer = userData;
      } else if (userData.color === "black") {
        blackPlayer = userData;
      }
    }

    if (room.botSettings?.enabled && room.botSettings.color === "white" && !whitePlayer) {
      whitePlayer = {
        userName: room.botSettings.name,
        avatar: room.botSettings.avatar
      };
    }

    if (room.botSettings?.enabled && room.botSettings.color === "black" && !blackPlayer) {
      blackPlayer = {
        userName: room.botSettings.name,
        avatar: room.botSettings.avatar
      };
    }

    // Если нет обоих игроков, не сохраняем
    if (!whitePlayer || !blackPlayer) {
      console.log(`⏭️ Game not saved: roomId=${roomId}, missing player snapshot`);
      return;
    }

    // Получаем начальную FEN
    // Если есть история ходов, пытаемся определить начальную позицию
    // Для стандартной игры это INITIAL_FEN, для кастомной - позиция до первого хода
    const initialFEN = room.initialFEN || INITIAL_FEN;

    // Фильтруем moveHistory, оставляя только нужные поля и убирая лишние из figure
    const filteredMoveHistory = room.gameState.moveHistory.map(move => ({
      FEN: move.FEN,
      from: move.from,
      to: move.to,
      figure: {
        color: move.figure.color,
        type: move.figure.type
      }
    }));

    console.log(`📝 Saving game: roomId=${roomId}, moveHistory length=${filteredMoveHistory.length}`);

    // Проверяем, не сохранена ли уже игра с таким roomId
    const existingGame = await Game.findOne({ roomId: roomId });
    
    if (existingGame) {
      // Если игра уже существует, не обновляем её - данные уже сохранены
      // Это предотвращает перезапись данных при реконнекте клиента
      console.log(`⏭️ Game already exists in database: roomId=${roomId}, skipping save to prevent data overwrite`);
      await handleTournamentGameFinished(roomId, room);
      return;
    }
    
      // Создаем новую запись игры только если её еще нет
    // Создаем новую запись игры
      const gameData = {
        roomId: roomId,
        whitePlayer: {
          userId: whitePlayer.registeredUserId || undefined,
          wuid: whitePlayer.registeredUserId?.toString() ?? whitePlayer.wuid ?? normalizeGuestId(whitePlayer.clientId) ?? undefined,
          userName: whitePlayer.userName,
          avatar: whitePlayer.avatar
        },
        blackPlayer: {
          userId: blackPlayer.registeredUserId || undefined,
          wuid: blackPlayer.registeredUserId?.toString() ?? blackPlayer.wuid ?? normalizeGuestId(blackPlayer.clientId) ?? undefined,
          userName: blackPlayer.userName,
          avatar: blackPlayer.avatar
        },
        initialFEN: initialFEN,
        finalFEN: room.gameState.currentFEN,
        moveHistory: filteredMoveHistory,
        result: room.gameState.gameResult,
        gameMode: room.gameMode,
        vsBot: room.botSettings?.enabled === true,
        startedVia: room.startedVia,
        excludedFromAnalysis: room.excludedFromAnalysis === true,
        excludedFromPuzzles: room.excludedFromPuzzles === true,
        timer: room.gameState.timer,
        startedAt: room.gameStartedAt || new Date(),
        endedAt: new Date(),
        hasMobilePlayer: room.hasMobilePlayer || false
      };

      // Сохраняем в базу данных
      const game = new Game(gameData);
      await saveFinishedGame(game);
      await handleTournamentGameFinished(roomId, room);
      
      console.log(`✅ Game saved to database: roomId=${roomId}, result=${gameData.result.resultType}, moveHistory length=${game.moveHistory?.length || 0}`);
  } catch (error) {
    console.error('❌ Failed to save game to database:', error);
    // Не прерываем выполнение, если сохранение не удалось
  }
}

// Запускаем периодическую очистку неактивных комнат
setInterval(() => {
  cleanupInactiveRooms();
}, CLEANUP_INTERVAL);

// Сброс счетчика сообщений в секунду для метрик
let messageCountInSecond = 0;
setInterval(() => {
  metrics.messagesPerSecond = messageCountInSecond;
  messageCountInSecond = 0;
}, METRICS_RESET_INTERVAL);

// Функция для синхронизации currentColor с currentPlayer
function syncCurrentColor(room: Room) {
    room.gameState.currentColor = room.gameState.currentPlayer;
}

// Функция для извлечения текущего игрока из FEN
// FEN формат: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
// Вторая часть (после первого пробела) указывает, чей ход: 'w' для белых, 'b' для черных
function getCurrentPlayerFromFEN(fen: string): "white" | "black" {
    const parts = fen.split(' ');
    if (parts.length < 2) {
        return "white"; // По умолчанию белые
    }
    const activeColor = parts[1].toLowerCase();
    return activeColor === 'b' ? "black" : "white";
}

function rollbackRoomToMoveIndex(room: Room, moveCount: number) {
  const clampedMoveCount = Math.max(0, Math.min(moveCount, room.gameState.moveHistory.length));
  const nextHistory = room.gameState.moveHistory.slice(0, clampedMoveCount);
  const nextFen = nextHistory.length > 0
    ? nextHistory[nextHistory.length - 1]!.FEN
    : room.initialFEN;

  room.gameState.moveHistory = nextHistory;
  room.gameState.currentFEN = nextFen;
  room.gameState.currentPlayer = getCurrentPlayerFromFEN(nextFen);
  syncCurrentColor(room);

  room.gameState.gameEnded = false;
  room.gameState.gameResult = undefined;
  room.gameState.drawOffer = undefined;
  room.gameState.drawOfferCount = {};

  return {
    moveCount: clampedMoveCount,
    lastMove: nextHistory.length > 0 ? nextHistory[nextHistory.length - 1] : undefined
  };
}

function isManualBotRoom(room: Room): boolean {
  return room.botSettings?.enabled === true;
}

function getRandomMatchTimeConfig(rawTimeMinutes?: unknown, rawIncrementSeconds?: unknown): RandomMatchTimeControl {
  const parsedTimeMinutes = Number(rawTimeMinutes);
  const parsedIncrementSeconds = Number(rawIncrementSeconds);

  const timeMinutes = Number.isFinite(parsedTimeMinutes) && parsedTimeMinutes > 0
    ? Math.min(Math.floor(parsedTimeMinutes), 120)
    : 10;
  const incrementSeconds = Number.isFinite(parsedIncrementSeconds) && parsedIncrementSeconds >= 0
    ? Math.min(Math.floor(parsedIncrementSeconds), 120)
    : 0;

  return { timeMinutes, incrementSeconds };
}

function parseTimerConfig(rawConfig: any) {
  const whiteTimer = Number(rawConfig?.whiteTimer ?? DEFAULT_TIME_SECONDS);
  const blackTimer = Number(rawConfig?.blackTimer ?? DEFAULT_TIME_SECONDS);
  const increment = Number(rawConfig?.increment ?? 0);

  const normalizedWhiteTimer = Number.isFinite(whiteTimer) && whiteTimer > 0 ? Math.floor(whiteTimer) : DEFAULT_TIME_SECONDS;
  const normalizedBlackTimer = Number.isFinite(blackTimer) && blackTimer > 0 ? Math.floor(blackTimer) : DEFAULT_TIME_SECONDS;
  const normalizedIncrement = Number.isFinite(increment) && increment >= 0 ? Math.floor(increment) : 0;

  const gameMode: GameMode = rawConfig?.gameMode === "twoQueens" ? "twoQueens" : "standard";
  const currentFEN = gameMode === "twoQueens"
    ? TWO_QUEENS_FEN
    : ((rawConfig?.currentFEN && typeof rawConfig.currentFEN === 'string' && rawConfig.currentFEN.trim())
      ? rawConfig.currentFEN
      : INITIAL_FEN);
  const firstPlayerColor = (rawConfig?.color === "white" || rawConfig?.color === "black")
    ? rawConfig.color
    : undefined;
  const botEnabled = rawConfig?.vsBot === true || rawConfig?.vsBot === 'true';
  const effectiveBotEnabled = gameMode === "twoQueens" ? false : botEnabled;
  const forceDisableAIhints = rawConfig?.forceDisableAIhints === true || rawConfig?.forceDisableAIhints === 'true';
  const botDifficulty: BotDifficulty = rawConfig?.botDifficulty === 'super_easy' || rawConfig?.botDifficulty === 'easy' || rawConfig?.botDifficulty === 'hard'
    ? rawConfig.botDifficulty
    : 'medium';
  const botMoveTimeMsRaw = Number(rawConfig?.botMoveTimeMs ?? 800);
  const botMoveTimeMs = Number.isFinite(botMoveTimeMsRaw) && botMoveTimeMsRaw > 0
    ? Math.floor(botMoveTimeMsRaw)
    : 800;
  const withAIhints = forceDisableAIhints || gameMode === "twoQueens"
    ? false
    : (effectiveBotEnabled || rawConfig?.withAIhints === true || rawConfig?.withAIhints === 'true');

  return {
    whiteTimer: normalizedWhiteTimer,
    blackTimer: normalizedBlackTimer,
    increment: normalizedIncrement,
    currentFEN,
    firstPlayerColor,
    botEnabled: effectiveBotEnabled,
    botDifficulty,
    botMoveTimeMs,
    withAIhints,
    forceDisableAIhints: forceDisableAIhints || gameMode === "twoQueens",
    gameMode,
    excludedFromAnalysis: gameMode === "twoQueens",
    excludedFromPuzzles: gameMode === "twoQueens",
  };
}

function buildUniqueUserNameInRoom(room: Room, requestedName: string): string {
  const trimmed = requestedName.trim();
  const baseName = trimmed || "Anonymous cat";

  const usedNames = new Set(
    Array.from(room.users.values()).map((user) => user.userName.toLowerCase())
  );

  if (!usedNames.has(baseName.toLowerCase())) {
    return baseName;
  }

  const guestCandidates = GUEST_CAT_WORDS.map((word) => `${word} cat`);
  for (const candidate of guestCandidates) {
    if (!usedNames.has(candidate.toLowerCase())) {
      return candidate;
    }
  }

  let suffix = 2;
  while (usedNames.has(`${baseName} ${suffix}`.toLowerCase())) {
    suffix++;
  }

  return `${baseName} ${suffix}`;
}

function generateGuestCatName(excludedNames: Set<string> = new Set()): string {
  const candidates = GUEST_CAT_WORDS.map((word) => `${word} cat`);
  const normalizedExcluded = new Set(Array.from(excludedNames).map((name) => name.toLowerCase()));
  const available = candidates.filter((candidate) => !normalizedExcluded.has(candidate.toLowerCase()));

  if (available.length > 0) {
    return available[Math.floor(Math.random() * available.length)] as string;
  }

  const fallbackBase = candidates[Math.floor(Math.random() * candidates.length)] as string;
  let suffix = 2;
  while (normalizedExcluded.has(`${fallbackBase} ${suffix}`.toLowerCase())) {
    suffix++;
  }
  return `${fallbackBase} ${suffix}`;
}

function createRoomWithConfig(rawConfig: any, source?: 'quickPlay' | 'tournament') {
  const roomId = generateShortId();
  const timerConfig = parseTimerConfig(rawConfig);
  const currentPlayer = getCurrentPlayerFromFEN(timerConfig.currentFEN);

  const room: Room = {
    users: new Map(),
    spectators: new Map(),
    initialFEN: timerConfig.currentFEN,
    startedVia: source ?? (timerConfig.botEnabled ? 'selectedBot' : 'friend'),
    gameMode: timerConfig.gameMode,
    excludedFromAnalysis: timerConfig.excludedFromAnalysis,
    excludedFromPuzzles: timerConfig.excludedFromPuzzles,
    gameState: {
      gameType: timerConfig.gameMode === "twoQueens" ? "twoQueens" : undefined,
      gameMode: timerConfig.gameMode,
      excludedFromAnalysis: timerConfig.excludedFromAnalysis,
      excludedFromPuzzles: timerConfig.excludedFromPuzzles,
      currentFEN: timerConfig.currentFEN,
      moveHistory: [],
      currentPlayer: currentPlayer,
      currentColor: currentPlayer,
      withAIhints: timerConfig.withAIhints,
      gameStarted: false,
      gameEnded: false,
      gameResult: undefined,
      drawOffer: undefined,
      drawOfferCount: {},
      timer: {
        whiteTime: timerConfig.whiteTimer,
        blackTime: timerConfig.blackTimer,
        whiteIncrement: timerConfig.increment,
        blackIncrement: timerConfig.increment,
        initialWhiteTime: timerConfig.whiteTimer,
        initialBlackTime: timerConfig.blackTimer,
      }
    },
    firstPlayerColor: timerConfig.firstPlayerColor,
    hasMobilePlayer: undefined,
    botSettings: timerConfig.botEnabled ? {
      enabled: true,
      difficulty: timerConfig.botDifficulty,
      moveTimeMs: timerConfig.botMoveTimeMs,
      name: typeof rawConfig?.botName === 'string' && rawConfig.botName.trim()
        ? rawConfig.botName.trim()
        : 'Chesson Bot',
      avatar: '0',
      allowAIhints: !timerConfig.forceDisableAIhints,
    } : undefined
  };

  rooms.set(roomId, room);
  updateRoomActivity(roomId);
  metrics.roomsCreated++;
  updateMetrics();

  return {
    roomId,
    room,
    timerConfig
  };
}

function parseCookiesFromHeader(cookieHeader: string): Record<string, string> {
  return cookieHeader.split(';').reduce((acc: Record<string, string>, cookie) => {
    const [key, ...valueParts] = cookie.trim().split('=');
    const value = valueParts.join('=');
    if (key && value) {
      acc[key] = value;
    }
    return acc;
  }, {});
}

function signTournamentAdminCookiePayload(payload: string): string {
  return crypto
    .createHmac('sha256', TOURNAMENT_ADMIN_SECRET)
    .update(payload)
    .digest('base64url');
}

function encodeTournamentAdminCookie(ids: string[]): string {
  const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
  const payload = Buffer.from(JSON.stringify({ ids: uniqueIds }), 'utf8').toString('base64url');
  return `${payload}.${signTournamentAdminCookiePayload(payload)}`;
}

function readTournamentAdminIds(headers: Record<string, string | undefined>): Set<string> {
  const cookieHeader = headers.cookie || '';
  const cookies = parseCookiesFromHeader(cookieHeader);
  const rawCookie = cookies[TOURNAMENT_ADMIN_COOKIE];
  if (!rawCookie) {
    return new Set();
  }

  const [payload, signature] = rawCookie.split('.');
  if (!payload || !signature || signature !== signTournamentAdminCookiePayload(payload)) {
    return new Set();
  }

  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!Array.isArray(decoded.ids)) {
      return new Set();
    }
    return new Set(decoded.ids.filter((id: unknown) => typeof id === 'string' && id.length > 0));
  } catch {
    return new Set();
  }
}

function setTournamentAdminCookie(
  set: { headers: Record<string, any> },
  headers: Record<string, string | undefined>,
  tournamentId: string
) {
  const ids = readTournamentAdminIds(headers);
  ids.add(tournamentId);
  const value = encodeTournamentAdminCookie([...ids]);
  appendSetCookie(
    set,
    `${TOURNAMENT_ADMIN_COOKIE}=${value}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${TOURNAMENT_ADMIN_COOKIE_MAX_AGE}${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`
  );
}

async function getAuthenticatedUserFromHeaders(headers: { cookie?: string | null }) {
  const cookieHeader = headers.cookie || '';
  const cookies = parseCookiesFromHeader(cookieHeader);
  const authToken = cookies.authToken;

  if (!authToken) {
    return null;
  }

  const payload = await verifyToken(authToken);
  if (!payload?.userId) {
    return null;
  }

  const user = await User.findById(payload.userId);
  if (!user || (user as any).isBlocked) {
    return null;
  }

  markOnline(String(user._id));
  return {
    userId: (user._id as mongoose.Types.ObjectId).toString(),
    userName: user.name || user.login,
    avatar: user.avatar || '0'
  };
}

function tournamentParticipantId() {
  return `p_${generateShortId()}_${Math.random().toString(36).slice(2, 6)}`;
}

function tournamentRoundId() {
  return `r_${generateShortId()}_${Math.random().toString(36).slice(2, 6)}`;
}

function tournamentMatchId() {
  return `m_${generateShortId()}_${Math.random().toString(36).slice(2, 6)}`;
}

function normalizeTournamentTitle(rawTitle: unknown) {
  const title = typeof rawTitle === 'string' ? rawTitle.trim() : '';
  return title.slice(0, 120);
}

function normalizeTournamentNickname(rawNickname: unknown) {
  const nickname = typeof rawNickname === 'string' ? rawNickname.trim() : '';
  return nickname.slice(0, 40);
}

function getCompletedTournamentStandings(tournament: any) {
  const standings = new Map<string, any>();
  const opponentsByParticipant = new Map<string, string[]>();

  for (const participant of tournament.participants || []) {
    if (participant.removed && !(tournament.rounds || []).some((round: any) =>
      (round.matches || []).some((match: any) => match.playerAId === participant.id || match.playerBId === participant.id)
    )) {
      continue;
    }

    standings.set(participant.id, {
      participantId: participant.id,
      nickname: participant.nickname,
      avatar: participant.avatar,
      active: participant.active && !participant.removed,
      connected: participant.connected,
      points: 0,
      buchholz: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      byes: 0
    });
    opponentsByParticipant.set(participant.id, []);
  }

  for (const round of tournament.rounds || []) {
    for (const match of round.matches || []) {
      if (match.status !== 'completed') {
        continue;
      }

      const playerA = standings.get(match.playerAId);
      if (!playerA) {
        continue;
      }

      if (!match.playerBId) {
        if (match.result === 'bye') {
          playerA.points += 1;
          playerA.byes += 1;
        } else if (match.result === 'absent') {
          playerA.losses += 1;
        }
        continue;
      }

      const playerB = standings.get(match.playerBId);
      if (!playerB) {
        continue;
      }

      opponentsByParticipant.get(match.playerAId)?.push(match.playerBId);
      opponentsByParticipant.get(match.playerBId)?.push(match.playerAId);

      if (match.result === 'playerA') {
        playerA.points += 1;
        playerA.wins += 1;
        playerB.losses += 1;
      } else if (match.result === 'playerB') {
        playerB.points += 1;
        playerB.wins += 1;
        playerA.losses += 1;
      } else if (match.result === 'draw') {
        playerA.points += 0.5;
        playerB.points += 0.5;
        playerA.draws += 1;
        playerB.draws += 1;
      }
    }
  }

  for (const [participantId, standing] of standings.entries()) {
    const opponents = opponentsByParticipant.get(participantId) || [];
    standing.points = Math.round(standing.points * 100) / 100;
    standing.buchholz = Math.round(opponents.reduce((sum, opponentId) => {
      return sum + (standings.get(opponentId)?.points || 0);
    }, 0) * 100) / 100;
  }

  return [...standings.values()].sort((left, right) => {
    if (right.points !== left.points) return right.points - left.points;
    if (right.buchholz !== left.buchholz) return right.buchholz - left.buchholz;
    if (right.wins !== left.wins) return right.wins - left.wins;
    return left.nickname.localeCompare(right.nickname, 'ru');
  });
}

function buildTournamentResponse(tournament: any) {
  const plain = typeof tournament.toObject === 'function' ? tournament.toObject() : tournament;
  return {
    id: plain._id?.toString?.() || plain.id,
    title: plain.title,
    roundsCount: plain.roundsCount,
    timeControl: {
      timeMinutes: plain.timeControl?.timeMinutes ?? 10,
      incrementSeconds: plain.timeControl?.incrementSeconds ?? 0
    },
    roundDelaySeconds: plain.roundDelaySeconds ?? TOURNAMENT_NEXT_ROUND_DELAY_SECONDS,
    coffeeBreak: {
      enabled: plain.coffeeBreak?.enabled ?? false,
      afterRound: plain.coffeeBreak?.afterRound ?? 1,
      durationMinutes: plain.coffeeBreak?.durationMinutes ?? 5
    },
    creatorUserId: plain.creatorUserId?.toString?.() || plain.creatorUserId,
    status: plain.status,
    participants: (plain.participants || []).map((participant: any) => ({
      id: participant.id,
      userId: participant.userId?.toString?.() || participant.userId || null,
      nickname: participant.nickname,
      avatar: participant.avatar,
      active: participant.active,
      removed: participant.removed,
      connected: participant.connected,
      joinedAt: participant.joinedAt,
      leftAt: participant.leftAt
    })),
    rounds: (plain.rounds || []).map((round: any) => ({
      id: round.id,
      number: round.number,
      status: round.status,
      kind: round.kind || 'swiss',
      startedAt: round.startedAt,
      endedAt: round.endedAt,
      matches: (round.matches || []).map((match: any) => ({
        id: match.id,
        playerAId: match.playerAId,
        playerBId: match.playerBId || null,
        gameRoomId: match.gameRoomId || null,
        status: match.status,
        result: match.result || null,
        startedAt: match.startedAt,
        endedAt: match.endedAt
      }))
    })),
    currentRoundNumber: plain.currentRoundNumber,
    finishAfterCurrentRound: plain.finishAfterCurrentRound,
    tieBreakDeclined: plain.tieBreakDeclined ?? false,
    nextRoundDelayKind: plain.nextRoundDelayKind || null,
    startAt: plain.startAt,
    waitingForPlayers: shouldWaitBeforeNextTournamentRound(plain) && !allActiveTournamentParticipantsConnected(plain),
    tieBreakAvailable: isTournamentPrizeTieBreakAvailable(plain),
    standings: getCompletedTournamentStandings(plain),
    createdAt: plain.createdAt,
    updatedAt: plain.updatedAt
  };
}

async function canManageTournament(tournament: any, headers: Record<string, string | undefined>): Promise<boolean> {
  if (!tournament) {
    return false;
  }

  const tournamentId = tournament._id?.toString?.() || tournament.id?.toString?.();
  const authUser = await getAuthenticatedUserFromHeaders(headers);
  if (
    authUser &&
    tournament.creatorUserId &&
    tournament.creatorUserId.toString() === authUser.userId
  ) {
    return true;
  }

  return Boolean(tournamentId && readTournamentAdminIds(headers).has(tournamentId));
}

async function buildTournamentResponseForRequest(tournament: any, headers: Record<string, string | undefined>) {
  return {
    ...buildTournamentResponse(tournament),
    canManage: await canManageTournament(tournament, headers)
  };
}

function getPrizeTieGroups(tournament: any) {
  if (!tournament || tournament.tieBreakDeclined) {
    return [];
  }

  const hasTieBreakRounds = (tournament.rounds || []).some((round: any) => round.kind === 'tiebreak');
  if (hasTieBreakRounds) {
    return [];
  }

  const standings = getCompletedTournamentStandings(tournament);
  const prizePlaces = 3;
  if (standings.length < 2) {
    return [];
  }

  const groupsByScoreAndBuchholz = new Map<string, any[]>();
  for (const standing of standings) {
    const groupKey = `${standing.points}:${standing.buchholz}`;
    const group = groupsByScoreAndBuchholz.get(groupKey);
    if (group) {
      group.push(standing);
    } else {
      groupsByScoreAndBuchholz.set(groupKey, [standing]);
    }
  }

  const indexById = new Map(standings.map((standing: any, index: number) => [standing.participantId, index]));

  return [...groupsByScoreAndBuchholz.values()]
    .filter((group) => group.length > 1)
    .filter((group) =>
      group.some((standing: any) => (indexById.get(standing.participantId) ?? Number.MAX_SAFE_INTEGER) < prizePlaces)
    )
    .sort((left, right) => {
      const leftIndex = Math.min(...left.map((standing: any) => indexById.get(standing.participantId) ?? Number.MAX_SAFE_INTEGER));
      const rightIndex = Math.min(...right.map((standing: any) => indexById.get(standing.participantId) ?? Number.MAX_SAFE_INTEGER));
      return leftIndex - rightIndex;
    });
}

function isTournamentPrizeTieBreakAvailable(tournament: any) {
  if (!tournament || tournament.status !== 'finished') {
    return false;
  }

  return getPrizeTieGroups(tournament).length > 0;
}

function getTournamentRoundDelaySeconds(tournament: any) {
  const rawDelay = Number(tournament.roundDelaySeconds ?? TOURNAMENT_NEXT_ROUND_DELAY_SECONDS);
  if (!Number.isFinite(rawDelay)) {
    return TOURNAMENT_NEXT_ROUND_DELAY_SECONDS;
  }

  return Math.max(
    TOURNAMENT_MIN_ROUND_DELAY_SECONDS,
    Math.min(Math.floor(rawDelay), TOURNAMENT_MAX_ROUND_DELAY_SECONDS)
  );
}

function getTournamentCoffeeBreakDelaySeconds(tournament: any, latestRoundNumber: number) {
  if (!tournament?.coffeeBreak?.enabled) {
    return null;
  }

  const afterRound = Number(tournament.coffeeBreak.afterRound);
  if (!Number.isFinite(afterRound) || Math.floor(afterRound) !== latestRoundNumber) {
    return null;
  }

  const rawMinutes = Number(tournament.coffeeBreak.durationMinutes);
  const durationMinutes = Number.isFinite(rawMinutes)
    ? Math.max(
      TOURNAMENT_MIN_COFFEE_BREAK_MINUTES,
      Math.min(Math.floor(rawMinutes), TOURNAMENT_MAX_COFFEE_BREAK_MINUTES)
    )
    : 5;

  return durationMinutes * 60;
}

function getNextTournamentRoundDelayConfig(tournament: any) {
  const latestRound = getLatestTournamentRound(tournament);
  const coffeeBreakDelaySeconds = latestRound
    ? getTournamentCoffeeBreakDelaySeconds(tournament, latestRound.number)
    : null;

  if (coffeeBreakDelaySeconds !== null) {
    return {
      seconds: coffeeBreakDelaySeconds,
      kind: 'coffeeBreak' as const
    };
  }

  return {
    seconds: getTournamentRoundDelaySeconds(tournament),
    kind: 'regular' as const
  };
}

function getNextTournamentRoundDelaySeconds(tournament: any) {
  return getNextTournamentRoundDelayConfig(tournament).seconds;
}

function broadcastTournament(tournament: any) {
  const tournamentId = tournament._id?.toString?.() || tournament.id?.toString?.();
  if (!tournamentId) {
    return;
  }

  const clients = tournamentClients.get(tournamentId);
  if (!clients) {
    return;
  }

  const payload = {
    type: 'tournamentState',
    tournament: buildTournamentResponse(tournament),
    time: Date.now()
  };

  for (const [, client] of clients) {
    try {
      client.send(payload);
    } catch (error) {
      // Ignore stale websocket sends; close cleanup will remove them.
    }
  }
}

function finishTournament(tournament: any) {
  clearTournamentStartTimer(tournament._id.toString());
  tournament.status = 'finished';
  tournament.startAt = undefined;
  tournament.nextRoundDelayKind = undefined;

  for (const participant of tournament.participants || []) {
    participant.active = false;
    participant.connected = false;
    participant.leftAt = participant.leftAt || new Date();
  }
}

function getPreviousTournamentOpponents(tournament: any) {
  const previousOpponents = new Map<string, Set<string>>();
  for (const participant of tournament.participants || []) {
    previousOpponents.set(participant.id, new Set());
  }

  for (const round of tournament.rounds || []) {
    for (const match of round.matches || []) {
      if (!match.playerBId) {
        continue;
      }
      previousOpponents.get(match.playerAId)?.add(match.playerBId);
      previousOpponents.get(match.playerBId)?.add(match.playerAId);
    }
  }

  return previousOpponents;
}

function generateTournamentSwissMatches(tournament: any) {
  const activeParticipants = (tournament.participants || []).filter((participant: any) =>
    participant.active && !participant.removed
  );

  const standings = getCompletedTournamentStandings(tournament);
  const standingsById = new Map(standings.map((standing: any) => [standing.participantId, standing]));
  const previousOpponents = getPreviousTournamentOpponents(tournament);

  const sortTournamentPlayers = (players: any[]) => [...players].sort((left: any, right: any) => {
    const leftStanding: any = standingsById.get(left.id);
    const rightStanding: any = standingsById.get(right.id);
    if ((rightStanding?.points || 0) !== (leftStanding?.points || 0)) {
      return (rightStanding?.points || 0) - (leftStanding?.points || 0);
    }
    if ((rightStanding?.buchholz || 0) !== (leftStanding?.buchholz || 0)) {
      return (rightStanding?.buchholz || 0) - (leftStanding?.buchholz || 0);
    }
    return left.nickname.localeCompare(right.nickname, 'ru');
  });

  const matches: any[] = [];
  const now = new Date();
  const byeCounts = new Map<string, number>();

  for (const round of tournament.rounds || []) {
    for (const match of round.matches || []) {
      if (match.result === 'bye') {
        byeCounts.set(match.playerAId, (byeCounts.get(match.playerAId) || 0) + 1);
      }
    }
  }

  const connectedParticipants = sortTournamentPlayers(activeParticipants.filter((participant: any) => participant.connected));
  const disconnectedParticipants = sortTournamentPlayers(activeParticipants.filter((participant: any) => !participant.connected));
  let byePlayer: any | undefined;

  if (activeParticipants.length % 2 === 1) {
    const byeCandidates = connectedParticipants.length % 2 === 1
      ? connectedParticipants
      : disconnectedParticipants.length > 0
        ? disconnectedParticipants
        : connectedParticipants;

    byePlayer = [...byeCandidates].sort((left: any, right: any) => {
      const leftByeCount = byeCounts.get(left.id) || 0;
      const rightByeCount = byeCounts.get(right.id) || 0;
      if (leftByeCount !== rightByeCount) return leftByeCount - rightByeCount;
      const leftStanding: any = standingsById.get(left.id);
      const rightStanding: any = standingsById.get(right.id);
      if ((leftStanding?.points || 0) !== (rightStanding?.points || 0)) {
        return (leftStanding?.points || 0) - (rightStanding?.points || 0);
      }
      return left.nickname.localeCompare(right.nickname, 'ru');
    })[0];

    if (byePlayer) {
      matches.push({
        id: tournamentMatchId(),
        playerAId: byePlayer.id,
        status: 'completed',
        result: 'bye',
        startedAt: now,
        endedAt: now
      });
    }
  }

  for (const participant of disconnectedParticipants) {
    if (participant.id === byePlayer?.id) {
      continue;
    }

    matches.push({
      id: tournamentMatchId(),
      playerAId: participant.id,
      status: 'completed',
      result: 'absent',
      startedAt: now,
      endedAt: now
    });
  }

  const sortedPlayers = connectedParticipants.filter((participant: any) => participant.id !== byePlayer?.id);

  while (sortedPlayers.length > 0) {
    const playerA = sortedPlayers.shift();
    if (!playerA) break;

    let bestIndex = sortedPlayers.findIndex((candidate: any) =>
      !previousOpponents.get(playerA.id)?.has(candidate.id)
    );
    if (bestIndex < 0) {
      bestIndex = 0;
    }

    const playerB = sortedPlayers.splice(bestIndex, 1)[0];
    if (!playerB) {
      matches.push({
        id: tournamentMatchId(),
        playerAId: playerA.id,
        status: 'completed',
        result: 'bye',
        startedAt: now,
        endedAt: now
      });
      continue;
    }

    const timeMinutes = Number(tournament.timeControl?.timeMinutes ?? 10);
    const incrementSeconds = Number(tournament.timeControl?.incrementSeconds ?? 0);
    const timeSeconds = Math.max(1, Math.floor(timeMinutes)) * 60;
    const increment = Math.max(0, Math.floor(incrementSeconds));

    const { roomId, room } = createRoomWithConfig({
      whiteTimer: timeSeconds,
      blackTimer: timeSeconds,
      increment,
      forceDisableAIhints: true,
      color: 'white'
    }, 'tournament');

    const roundNumber = (tournament.rounds?.length || 0) + 1;
    const matchId = tournamentMatchId();
    room.tournament = {
      tournamentId: tournament._id.toString(),
      roundNumber,
      matchId
    };
    room.gameState.gameType = 'tournament';
    room.gameState.tournamentId = tournament._id.toString();

    matches.push({
      id: matchId,
      playerAId: playerA.id,
      playerBId: playerB.id,
      gameRoomId: roomId,
      status: 'active',
      startedAt: new Date()
    });
  }

  return matches;
}

async function startTournamentRound(tournament: any) {
  if (!tournament || tournament.status === 'finished') {
    return tournament;
  }

  clearTournamentStartTimer(tournament._id.toString());

  const activeCount = (tournament.participants || []).filter((participant: any) =>
    participant.active && !participant.removed
  ).length;

  if (activeCount < 2) {
    finishTournament(tournament);
    tournament.finishAfterCurrentRound = true;
    await tournament.save();
    broadcastTournament(tournament);
    return tournament;
  }

  const matches = generateTournamentSwissMatches(tournament);
  const nextRoundNumber = (tournament.rounds?.length || 0) + 1;
  tournament.rounds.push({
    id: tournamentRoundId(),
    number: nextRoundNumber,
    kind: 'swiss',
    status: matches.every((match: any) => match.status === 'completed') ? 'completed' : 'active',
    matches,
    startedAt: new Date(),
    endedAt: matches.every((match: any) => match.status === 'completed') ? new Date() : undefined
  });
  tournament.currentRoundNumber = nextRoundNumber;
  tournament.status = 'running';
  tournament.startAt = undefined;
  tournament.nextRoundDelayKind = undefined;

  if (tournament.rounds[tournament.rounds.length - 1].status === 'completed') {
    if (nextRoundNumber >= tournament.roundsCount || tournament.finishAfterCurrentRound) {
      finishTournament(tournament);
    }
  }

  await tournament.save();
  broadcastTournament(tournament);
  return tournament;
}

function createTournamentTieBreakMatch(tournament: any, playerA: any, playerB: any, roundNumber: number) {
  const timeMinutes = Number(tournament.timeControl?.timeMinutes ?? 10);
  const incrementSeconds = Number(tournament.timeControl?.incrementSeconds ?? 0);
  const timeSeconds = Math.max(1, Math.floor(timeMinutes)) * 60;
  const increment = Math.max(0, Math.floor(incrementSeconds));

  const { roomId, room } = createRoomWithConfig({
    whiteTimer: timeSeconds,
    blackTimer: timeSeconds,
    increment,
    forceDisableAIhints: true,
    color: 'white'
  }, 'tournament');

  const matchId = tournamentMatchId();
  room.tournament = {
    tournamentId: tournament._id.toString(),
    roundNumber,
    matchId
  };
  room.gameState.gameType = 'tournament';
  room.gameState.tournamentId = tournament._id.toString();

  return {
    id: matchId,
    playerAId: playerA.id,
    playerBId: playerB.id,
    gameRoomId: roomId,
    status: 'active',
    startedAt: new Date()
  };
}

async function createPrizeTieBreakRound(tournament: any) {
  if (!tournament || tournament.status !== 'finished') {
    return false;
  }

  const prizeTieGroups = getPrizeTieGroups(tournament);
  if (prizeTieGroups.length === 0) {
    return false;
  }

  const matches: any[] = [];
  const nextRoundNumber = (tournament.rounds?.length || 0) + 1;
  const participantsById = new Map<string, any>((tournament.participants || []).map((participant: any) => [participant.id, participant]));

  for (const group of prizeTieGroups) {
    const participants = group
      .map((standing: any) => participantsById.get(standing.participantId))
      .filter((participant: any): participant is any => participant && !participant.removed);

    for (const participant of participants) {
      participant.active = true;
      participant.leftAt = undefined;
    }

    for (let index = 0; index < participants.length; index++) {
      for (let candidateIndex = index + 1; candidateIndex < participants.length; candidateIndex++) {
        matches.push(createTournamentTieBreakMatch(tournament, participants[index], participants[candidateIndex], nextRoundNumber));
      }
    }
  }

  if (matches.length === 0) {
    return false;
  }

  clearTournamentStartTimer(tournament._id.toString());
  tournament.status = 'running';
  tournament.startAt = undefined;
  tournament.finishAfterCurrentRound = false;
  tournament.tieBreakDeclined = false;
  tournament.currentRoundNumber = nextRoundNumber;
  tournament.rounds.push({
    id: tournamentRoundId(),
    number: nextRoundNumber,
    kind: 'tiebreak',
    status: 'active',
    matches,
    startedAt: new Date()
  });

  await tournament.save();
  broadcastTournament(tournament);
  return true;
}

async function scheduleTournamentRoundStart(tournament: any, delaySeconds: number, delayKind: 'regular' | 'coffeeBreak' = 'regular') {
  if (!tournament || tournament.status === 'finished') {
    return tournament;
  }

  const tournamentId = tournament._id.toString();
  clearTournamentStartTimer(tournamentId);

  tournament.status = 'scheduled';
  tournament.startAt = new Date(Date.now() + delaySeconds * 1000);
  tournament.nextRoundDelayKind = delayKind;
  await tournament.save();
  broadcastTournament(tournament);

  const timer = setTimeout(async () => {
    tournamentStartTimers.delete(tournamentId);
    const freshTournament = await Tournament.findById(tournamentId);
    if (freshTournament && freshTournament.status === 'scheduled') {
      await startTournamentRound(freshTournament);
    }
  }, delaySeconds * 1000);

  tournamentStartTimers.set(tournamentId, timer);
  return tournament;
}

function getActiveTournamentRound(tournament: any) {
  return [...(tournament.rounds || [])].reverse().find((round: any) => round.status === 'active');
}

function getLatestTournamentRound(tournament: any) {
  const rounds = tournament.rounds || [];
  return rounds.length > 0 ? rounds[rounds.length - 1] : undefined;
}

function shouldWaitBeforeNextTournamentRound(tournament: any) {
  if (!tournament || tournament.status !== 'running' || tournament.startAt || tournament.finishAfterCurrentRound) {
    return false;
  }

  const latestRound = getLatestTournamentRound(tournament);
  return Boolean(latestRound && latestRound.status === 'completed' && latestRound.number < tournament.roundsCount);
}

function allActiveTournamentParticipantsConnected(tournament: any) {
  const activeParticipants = (tournament.participants || []).filter((participant: any) =>
    participant.active && !participant.removed
  );

  return activeParticipants.length > 0 && activeParticipants.every((participant: any) => participant.connected);
}

async function maybeScheduleNextTournamentRound(tournament: any) {
  if (!shouldWaitBeforeNextTournamentRound(tournament)) {
    return false;
  }

  if (!allActiveTournamentParticipantsConnected(tournament)) {
    await tournament.save();
    broadcastTournament(tournament);
    return false;
  }

  const delayConfig = getNextTournamentRoundDelayConfig(tournament);
  await scheduleTournamentRoundStart(tournament, delayConfig.seconds, delayConfig.kind);
  return true;
}

async function handleTournamentGameFinished(roomId: string, room: Room) {
  if (!room.tournament) {
    return;
  }

  const tournament = await Tournament.findById(room.tournament.tournamentId);
  if (!tournament) {
    return;
  }

  const round = tournament.rounds.find((item: any) => item.number === room.tournament?.roundNumber);
  const match = round?.matches.find((item: any) => item.id === room.tournament?.matchId);
  if (!round || !match || match.status === 'completed') {
    return;
  }

  let whiteUser: UserData | null = null;
  let blackUser: UserData | null = null;
  for (const [, userData] of room.users) {
    if (userData.color === 'white') whiteUser = userData;
    if (userData.color === 'black') blackUser = userData;
  }

  const playerA = tournament.participants.find((participant: any) => participant.id === match.playerAId);
  const playerB = tournament.participants.find((participant: any) => participant.id === match.playerBId);

  const participantMatchesUser = (participant: any, userData: UserData | null) => {
    if (!participant || !userData) return false;
    if (participant.userId && userData.registeredUserId) {
      return participant.userId.toString() === userData.registeredUserId.toString();
    }
    return participant.nickname.toLowerCase() === userData.userName.toLowerCase();
  };

  const whiteParticipantId = participantMatchesUser(playerA, whiteUser)
    ? playerA?.id
    : participantMatchesUser(playerB, whiteUser)
      ? playerB?.id
      : undefined;
  const blackParticipantId = participantMatchesUser(playerA, blackUser)
    ? playerA?.id
    : participantMatchesUser(playerB, blackUser)
      ? playerB?.id
      : undefined;

  let result: 'playerA' | 'playerB' | 'draw' = 'draw';
  if (room.gameState.gameResult?.winColor === 'white' && whiteParticipantId) {
    result = whiteParticipantId === match.playerAId ? 'playerA' : 'playerB';
  } else if (room.gameState.gameResult?.winColor === 'black' && blackParticipantId) {
    result = blackParticipantId === match.playerAId ? 'playerA' : 'playerB';
  } else if (room.gameState.gameResult?.resultType === 'draw' || room.gameState.gameResult?.resultType === 'pat') {
    result = 'draw';
  }

  match.status = 'completed';
  match.result = result;
  match.endedAt = new Date();
  match.gameRoomId = roomId;

  if (round.matches.every((item: any) => item.status === 'completed')) {
    round.status = 'completed';
    round.endedAt = new Date();

    if (round.number >= tournament.roundsCount || tournament.finishAfterCurrentRound) {
      finishTournament(tournament);
    } else {
      await tournament.save();
      broadcastTournament(tournament);
      await maybeScheduleNextTournamentRound(tournament);
      return;
    }
  }

  await tournament.save();
  broadcastTournament(tournament);
}

async function completeTournamentMatchesForAbsentParticipant(tournament: any, participantId: string) {
  const activeRound = getActiveTournamentRound(tournament);
  if (!activeRound) {
    return false;
  }

  let changed = false;
  for (const match of activeRound.matches || []) {
    if (match.status !== 'active') {
      continue;
    }

    const participantIsInMatch = match.playerAId === participantId || match.playerBId === participantId;
    if (!participantIsInMatch) {
      continue;
    }

    const room = match.gameRoomId ? rooms.get(match.gameRoomId) : undefined;
    if (room?.gameState.gameStarted) {
      continue;
    }

    match.status = 'completed';
    match.endedAt = new Date();
    match.result = match.playerAId === participantId ? 'playerB' : 'playerA';
    changed = true;
  }

  if (!changed) {
    return false;
  }

  if (activeRound.matches.every((match: any) => match.status === 'completed')) {
    activeRound.status = 'completed';
    activeRound.endedAt = new Date();

    if (activeRound.number >= tournament.roundsCount || tournament.finishAfterCurrentRound) {
      finishTournament(tournament);
    } else {
      await tournament.save();
      broadcastTournament(tournament);
      await maybeScheduleNextTournamentRound(tournament);
      return true;
    }
  }

  return true;
}

function normalizeGuestId(guestIdRaw: unknown): string | null {
  if (typeof guestIdRaw !== 'string') {
    return null;
  }

  const guestId = guestIdRaw.trim();
  if (!guestId) {
    return null;
  }

  if (!/^[a-zA-Z0-9_-]{6,80}$/.test(guestId)) {
    return null;
  }

  return guestId;
}

async function getRandomMatchParticipant(headers: Record<string, string | undefined>, guestIdRaw?: unknown) {
  const authUser = await getAuthenticatedUserFromHeaders(headers);
  if (authUser) return `user:${authUser.userId}`;
  const guestId = normalizeGuestId(guestIdRaw);
  return guestId ? `guest:${guestId}` : null;
}

// Функция для извлечения позиции из FEN (без счетчиков ходов и полуходов)
// FEN формат: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
// Для троекратного повторения важны только первые 4 части: позиция, чей ход, права на рокировку, взятие на проходе
function extractPositionFromFEN(fen: string): string {
    const parts = fen.split(' ');
    // Берем первые 4 части: позиция, чей ход, права на рокировку, взятие на проходе
    return parts.slice(0, 4).join(' ');
}

// Функция для проверки троекратного повторения позиции
function checkThreefoldRepetition(room: Room): boolean {
    if (room.gameState.moveHistory.length < 2) {
        // Нужно минимум 2 хода для троекратного повторения
        return false;
    }

    // Извлекаем текущую позицию (без счетчиков)
    const currentPosition = extractPositionFromFEN(room.gameState.currentFEN);
    
    // moveHistory starts AFTER ply 1. Include the starting position as well.
    let repetitionCount = extractPositionFromFEN(room.initialFEN) === currentPosition ? 1 : 0;
    
    // Проверяем все позиции в истории ходов (включая только что добавленную)
    for (const move of room.gameState.moveHistory) {
        const movePosition = extractPositionFromFEN(move.FEN);
        if (movePosition === currentPosition) {
            repetitionCount++;
        }
    }
    
    // Если позиция встречается 3 или более раз - это троекратное повторение
    return repetitionCount >= 3;
}

// Функция для объявления ничьей по троекратному повторению
function declareDrawByThreefoldRepetition(room: Room, roomId: string) {
    room.gameState.gameEnded = true;
    room.gameState.gameResult = {
        resultType: "draw"
    };
    
    // Очищаем таймер комнаты
    clearRoomTimer(roomId);
    
    // Сохраняем игру в базу данных
    saveGameToDatabase(room, roomId);
    
    // Отправляем результат всем игрокам
    for (const { id, userData, spectator } of getRoomRecipients(room)) {
        if (userData.isConnected && userData.ws) {
            userData.ws.send({
                type: "gameResult",
                gameResult: room.gameState.gameResult,
                gameState: getRecipientGameState(room, id, spectator),
                time: Date.now()
            });
        }
    }
    
    // Отправляем системное сообщение
    for (const { userData } of getRoomRecipients(room)) {
        if (userData.isConnected && userData.ws) {
            userData.ws.send({
                system: true,
                message: "Threefold repetition! Draw by rule!",
                type: "gameEnd"
            });
        }
    }
}

// Функция для подсчета фигур на доске из FEN позиции
function countPieces(fenPosition: string): { white: { [piece: string]: number }, black: { [piece: string]: number } } {
    const pieces = {
        white: { K: 0, Q: 0, R: 0, B: 0, N: 0, P: 0 },
        black: { k: 0, q: 0, r: 0, b: 0, n: 0, p: 0 }
    };
    
    // Парсим FEN позицию (первая часть до пробела)
    const positionPart = fenPosition.split(' ')[0];
    
    // Проходим по каждому символу позиции
    for (const char of positionPart) {
        if (char === '/') continue; // Пропускаем разделители рядов
        
        // Если это цифра, пропускаем пустые клетки
        if (char >= '1' && char <= '8') continue;
        
        // Подсчитываем белые фигуры (заглавные)
        if (char === 'K') pieces.white.K++;
        else if (char === 'Q') pieces.white.Q++;
        else if (char === 'R') pieces.white.R++;
        else if (char === 'B') pieces.white.B++;
        else if (char === 'N') pieces.white.N++;
        else if (char === 'P') pieces.white.P++;
        
        // Подсчитываем черные фигуры (строчные)
        else if (char === 'k') pieces.black.k++;
        else if (char === 'q') pieces.black.q++;
        else if (char === 'r') pieces.black.r++;
        else if (char === 'b') pieces.black.b++;
        else if (char === 'n') pieces.black.n++;
        else if (char === 'p') pieces.black.p++;
    }
    
    return pieces;
}

function getTwoQueensEliminationWinner(fenPosition: string): "white" | "black" | undefined {
    const pieces = countPieces(fenPosition);
    const whitePiecesCount = pieces.white.K + pieces.white.Q + pieces.white.R + pieces.white.B + pieces.white.N + pieces.white.P;
    const blackPiecesCount = pieces.black.k + pieces.black.q + pieces.black.r + pieces.black.b + pieces.black.n + pieces.black.p;

    if (whitePiecesCount === 0 && blackPiecesCount > 0) {
        return "black";
    }

    if (blackPiecesCount === 0 && whitePiecesCount > 0) {
        return "white";
    }

    return undefined;
}

function declareTwoQueensElimination(room: Room, roomId: string, winColor: "white" | "black") {
    const lostColor = winColor === "white" ? "Black" : "White";
    const winnerLabel = winColor === "white" ? "White" : "Black";

    room.gameState.gameEnded = true;
    room.gameState.gameResult = {
        resultType: "mat",
        winColor
    };

    clearRoomTimer(roomId);
    saveGameToDatabase(room, roomId);

    for (const { id, userData, spectator } of getRoomRecipients(room)) {
        if (userData.isConnected && userData.ws) {
            userData.ws.send({
                type: "gameResult",
                gameResult: room.gameState.gameResult,
                gameState: getRecipientGameState(room, id, spectator),
                time: Date.now()
            });
        }
    }

    for (const { userData } of getRoomRecipients(room)) {
        if (userData.isConnected && userData.ws) {
            userData.ws.send({
                system: true,
                message: `2 Queens: ${lostColor} has no pieces left. ${winnerLabel} wins!`,
                type: "gameEnd"
            });
        }
    }
}

// Функция для проверки недостаточного материала (ничья)
function checkInsufficientMaterial(room: Room): boolean {
    const fen = room.gameState.currentFEN;
    const pieces = countPieces(fen);
    
    // Подсчитываем общее количество фигур каждого цвета (исключая королей)
    const whitePiecesCount = pieces.white.Q + pieces.white.R + pieces.white.B + pieces.white.N + pieces.white.P;
    const blackPiecesCount = pieces.black.q + pieces.black.r + pieces.black.b + pieces.black.n + pieces.black.p;
    
    // Проверка 1: Только короли у обоих игроков
    if (whitePiecesCount === 0 && blackPiecesCount === 0) {
        return true;
    }
    
    // Проверка 2: У одного только король, у другого король + конь
    // Белые: только король, черные: король + конь
    if (whitePiecesCount === 0 && blackPiecesCount === 1 && pieces.black.n === 1) {
        return true;
    }
    
    // Черные: только король, белые: король + конь
    if (blackPiecesCount === 0 && whitePiecesCount === 1 && pieces.white.N === 1) {
        return true;
    }
    
    return false;
}

// Функция для объявления ничьей по недостаточному материалу
function declareDrawByInsufficientMaterial(room: Room, roomId: string) {
    room.gameState.gameEnded = true;
    room.gameState.gameResult = {
        resultType: "draw"
    };
    
    // Очищаем таймер комнаты
    clearRoomTimer(roomId);
    
    // Сохраняем игру в базу данных
    saveGameToDatabase(room, roomId);
    
    // Отправляем результат всем игрокам
    for (const { id, userData, spectator } of getRoomRecipients(room)) {
        if (userData.isConnected && userData.ws) {
            userData.ws.send({
                type: "gameResult",
                gameResult: room.gameState.gameResult,
                gameState: getRecipientGameState(room, id, spectator),
                time: Date.now()
            });
        }
    }
    
    // Отправляем системное сообщение
    for (const { userData } of getRoomRecipients(room)) {
        if (userData.isConnected && userData.ws) {
            userData.ws.send({
                system: true,
                message: "Insufficient material! Draw by rule!",
                type: "gameEnd"
            });
        }
    }
}

function ensureRoomSpectators(room: Room) {
    if (!room.spectators) {
        room.spectators = new Map();
    }
    return room.spectators;
}

function getRoomRecipients(room: Room) {
    return [
        ...Array.from(room.users.entries()).map(([id, userData]) => ({ id, userData, spectator: false })),
        ...Array.from(ensureRoomSpectators(room).entries()).map(([id, userData]) => ({ id, userData, spectator: true }))
    ];
}

function getPlayerByColor(room: Room, color: "white" | "black") {
    return Array.from(room.users.entries()).find(([, userData]) => userData.color === color);
}

function spectatorPlayer(room: Room, color: PlayerInfo["color"]): PlayerInfo | undefined {
    const seat = getPlayerByColor(room, color)?.[1];
    if (seat) return { userId: color, color, userName: seat.userName, avatar: seat.avatar };
    const bot = room.botSettings;
    if (bot?.enabled && bot.color === color) {
        return { userId: "bot", color, userName: bot.name, avatar: bot.avatar };
    }
}

function getSpectatorGameState(room: Room): GameState {
    return {
        ...room.gameState,
        drawOffer: undefined,
        drawOfferCount: {},
        withAIhints: false,
        isSpectator: true,
        spectatorPaused: !room.gameState.gameEnded && !isLiveGame(room),
        spectatorsCount: room.spectators.size,
        player: spectatorPlayer(room, "white"),
        opponent: spectatorPlayer(room, "black")
    };
}

function joinSpectator(room: Room, ws: UserData['ws']) {
    room.spectators.set(uuidv4(), { userName: '', avatar: '', ws, isConnected: true });
    updateMetrics();
    ws.send({ type: "connection", gameState: getSpectatorGameState(room) });
}

function leaveSpectator(room: Room, ws: UserData['ws']) {
    for (const [id, viewer] of room.spectators) {
        if (viewer.ws.raw === ws.raw) {
            room.spectators.delete(id);
            updateMetrics();
            return;
        }
    }
}

function syncSpectators(room: Room) {
    if (!room.spectators.size || room.gameState.gameEnded) return;
    const gameState = getSpectatorGameState(room);
    for (const viewer of room.spectators.values()) {
        viewer.ws.send({ type: "reconnection", gameState });
    }
}

function getRecipientGameState(room: Room, recipientId: string, spectator: boolean): GameState {
    return spectator
        ? getSpectatorGameState(room)
        : getPersonalizedGameState(room, recipientId);
}

// Функция для получения персонализированного gameState для конкретного игрока
function rematchState(room: Room, userId: string): RematchState | undefined {
    if (!room.gameState.gameEnded || !room.gameState.gameStarted || room.tournament ||
        room.gameState.gameType === "tournament" || room.botSettings?.enabled ||
        room.gameState.gameResult?.reason === "leave" || room.rematch?.status === "accepted" ||
        room.users.size !== 2 || !room.users.has(userId)) return;
    for (const player of room.users.values()) {
        if (!player.color || (!player.registeredUserId && !player.clientId) ||
            !player.isConnected || player.ws.raw.readyState !== WebSocket.OPEN) return;
    }
    const offer = room.rematch;
    if (offer?.status === "pending") {
        return { status: offer.from === userId ? "sent" : "received", offerId: offer.id };
    }
    return { status: offer?.from === userId ? "declined" : "ready" };
}

function syncRematch(room: Room) {
    if (!room.gameState.gameEnded || room.rematch?.status === "accepted") return;
    for (const [id, player] of room.users) {
        if (player.isConnected && player.ws.raw.readyState === WebSocket.OPEN) {
            player.ws.send({ type: "rematchUpdate", rematch: rematchState(room, id) });
        }
    }
}

function handleRematch(room: Room, sender: string, action: "offer" | "cancel" | "accept" | "decline", offerId?: string) {
    const state = rematchState(room, sender);
    if (!state) return;
    if (action === "offer" && state.status === "ready") {
        room.rematch = { id: uuidv4(), from: sender, status: "pending" };
    } else if (room.rematch?.status === "pending" && offerId === room.rematch.id) {
        if (action === "cancel" && state.status === "sent") {
            room.rematch = undefined;
        } else if (action === "decline" && state.status === "received") {
            room.rematch.status = "declined";
        } else if (action === "accept" && state.status === "received") {
            // Reserve both seats before notifying either player. A new ID keeps the old result and analysis intact.
            const timer = room.gameState.timer;
            const next = createRoomWithConfig({
                currentFEN: room.initialFEN,
                gameMode: room.gameMode,
                withAIhints: room.gameState.withAIhints,
                whiteTimer: timer?.initialBlackTime,
                blackTimer: timer?.initialWhiteTime,
                increment: timer?.whiteIncrement,
            }, room.startedVia === "quickPlay" ? "quickPlay" : undefined);
            next.room.rematchSeats = Array.from(room.users.values(), player => ({
                registeredUserId: player.registeredUserId?.toString(),
                clientId: player.clientId,
                color: player.color === "white" ? "black" : "white",
            }));
            room.rematch.status = "accepted";
            for (const player of room.users.values()) {
                player.ws.send({ type: "rematchStart", roomId: next.roomId });
            }
            return;
        } else {
            return;
        }
    } else {
        return;
    }
    syncRematch(room);
}

function getPersonalizedGameState(room: Room, userId: string): GameState {
    const withAIhints = room.gameState.withAIhints === true;
    const manualBotRoom = isManualBotRoom(room);
    const spectatorCount = ensureRoomSpectators(room).size;
    const userData = room.users.get(userId);
    if (!userData) {
        // Если пользователь не найден, возвращаем базовый gameState без player/opponent
        return { ...room.gameState, withAIhints, manualBotRoom, isSpectator: false, spectatorsCount: spectatorCount };
    }

    const userColor = userData.color;
    if (!userColor) {
        // Если у пользователя нет цвета, возвращаем базовый gameState
        return { ...room.gameState, withAIhints, manualBotRoom, isSpectator: false, spectatorsCount: spectatorCount };
    }

    // Находим соперника
    const opponent = Array.from(room.users.entries()).find(
        ([id, user]) => id !== userId && user.color && user.color !== userColor
    );

    if (!opponent) {
        if (room.botSettings?.enabled && room.botSettings.color && room.botSettings.color !== userColor) {
            return {
                ...room.gameState,
                withAIhints,
                manualBotRoom,
                isSpectator: false,
                spectatorsCount: spectatorCount,
                player: {
                    userId: userId,
                    userName: userData.userName,
                    avatar: userData.avatar,
                    color: userColor
                },
                opponent: {
                    userId: 'bot',
                    userName: room.botSettings.name,
                    avatar: room.botSettings.avatar,
                    color: room.botSettings.color
                }
            };
        }

        // Если соперник не найден, возвращаем gameState только с player
        return {
            ...room.gameState,
            withAIhints,
            manualBotRoom,
            isSpectator: false,
            spectatorsCount: spectatorCount,
            player: {
                userId: userId,
                userName: userData.userName,
                avatar: userData.avatar,
                color: userColor
            }
        };
    }

    const [opponentUserId, opponentUserData] = opponent;

    // Создаем персонализированный gameState
    return {
        ...room.gameState,
        rematch: rematchState(room, userId),
        withAIhints,
        manualBotRoom,
        isSpectator: false,
        spectatorsCount: spectatorCount,
        player: {
            userId: userId,
            userName: userData.userName,
            avatar: userData.avatar,
            color: userColor
        },
        opponent: {
            userId: opponentUserId,
            userName: opponentUserData.userName,
            avatar: opponentUserData.avatar,
            color: opponentUserData.color!
        }
    };
}

function startRoomGame(room: Room, roomId: string) {
  if (room.gameState.gameStarted || room.gameState.gameEnded) {
    return;
  }

  room.gameState.gameStarted = true;
  room.gameStartedAt = new Date();

  createRoomTimer(roomId);

  for (const { id, userData, spectator } of getRoomRecipients(room)) {
    if (userData.isConnected && userData.ws) {
      userData.ws.send({
        system: true,
        message: "Game started! White moves first.",
        type: "gameStart",
        gameState: getRecipientGameState(room, id, spectator)
      });
    }
  }
}

async function triggerBotMoveIfNeeded(roomId: string) {
  const room = rooms.get(roomId);
  if (!room || !room.botSettings?.enabled || room.gameState.gameEnded || !room.gameState.gameStarted) {
    return;
  }

  if (!room.botSettings.color || room.gameState.currentPlayer !== room.botSettings.color) {
    return;
  }

  if (botMoveInProgressRooms.has(roomId)) {
    return;
  }

  botMoveInProgressRooms.add(roomId);

  try {
    const botMove = await chessBot.getRoomMove({
      fen: room.gameState.currentFEN,
      difficulty: room.botSettings.difficulty,
      moveTimeMs: room.botSettings.moveTimeMs
    });

    if (room.gameState.gameEnded) return;

    room.gameState.currentFEN = botMove.moveData.FEN;
    room.gameState.moveHistory.push(botMove.moveData);

    if (room.gameState.timer && room.botSettings.color === "white" && room.gameState.timer.whiteIncrement) {
      room.gameState.timer.whiteTime += room.gameState.timer.whiteIncrement;
    } else if (room.gameState.timer && room.botSettings.color === "black" && room.gameState.timer.blackIncrement) {
      room.gameState.timer.blackTime += room.gameState.timer.blackIncrement;
    }

    room.gameState.currentPlayer = getCurrentPlayerFromFEN(botMove.moveData.FEN);
    syncCurrentColor(room);

    if (checkThreefoldRepetition(room)) {
      declareDrawByThreefoldRepetition(room, roomId);
      return;
    }

    if (checkInsufficientMaterial(room)) {
      declareDrawByInsufficientMaterial(room, roomId);
      return;
    }

    for (const { id, userData, spectator } of getRoomRecipients(room)) {
      if (userData.isConnected && userData.ws) {
        userData.ws.send({
          type: "move",
          moveData: botMove.moveData,
          from: room.botSettings.name,
          userId: 'bot',
          gameState: getRecipientGameState(room, id, spectator),
          time: Date.now()
        });
      }
    }
  } catch (error) {
    if (!room.gameState.gameEnded) console.error('[chess-bot] Failed to make bot move:', error);
  } finally {
    botMoveInProgressRooms.delete(roomId);
  }
}

// Функция для безопасной очистки таймера комнаты
function clearRoomTimer(roomId: string) {
  const timer = roomTimers.get(roomId);
  if (timer) {
    try {
      clearInterval(timer);
    } catch (e) {
      console.error(`Error clearing timer for room ${roomId}:`, e);
    }
    roomTimers.delete(roomId);
  }
}

// Функция для создания таймера комнаты
function createRoomTimer(roomId: string) {
  // Очищаем существующий таймер если есть
  clearRoomTimer(roomId);

  // Создаем новый таймер
  const timer = setInterval(() => {
    const room = rooms.get(roomId);
    if (!room || !room.gameState.timer || room.gameState.gameEnded || !room.gameState.gameStarted) {
      return;
    }

    const { timer: timerState, currentPlayer } = room.gameState;
    if (!isLiveGame(room)) {
      // Keep the remaining player's socket alive without running down either clock.
      for (const player of room.users.values()) {
        if (player.isConnected) player.ws.send({
          type: "timerTick", timer: timerState, currentPlayer, time: Date.now(),
          claimableSince: claimableSince(room, player),
        });
      }
      return;
    }

    // Уменьшаем время текущего игрока
    if (currentPlayer === "white") {
      timerState.whiteTime--;
      if (timerState.whiteTime < 0) {
        // Время белых истекло - черные выиграли
        room.gameState.gameEnded = true;
        room.gameState.gameResult = {
          resultType: "resignation",
          winColor: "black"
        };

        // Очищаем таймер
        clearRoomTimer(roomId);

        // Сохраняем игру в базу данных
        saveGameToDatabase(room, roomId);

        // Отправляем результат всем игрокам
        for (const { id, userData, spectator } of getRoomRecipients(room)) {
          if (userData.isConnected && userData.ws) {
            userData.ws.send({
              type: "gameResult",
              gameResult: room.gameState.gameResult,
              gameState: getRecipientGameState(room, id, spectator),
              time: Date.now()
            });
          }
        }

        // Отправляем системное сообщение
        for (const { userData } of getRoomRecipients(room)) {
          if (userData.isConnected && userData.ws) {
            userData.ws.send({
              system: true,
              message: "White's time expired! Black wins!",
              type: "gameEnd"
            });
          }
        }

        return;
      }
    } else {
      timerState.blackTime--;
      if (timerState.blackTime < 0) {
        // Время черных истекло - белые выиграли
        room.gameState.gameEnded = true;
        room.gameState.gameResult = {
          resultType: "resignation",
          winColor: "white"
        };

        // Очищаем таймер
        clearRoomTimer(roomId);

        // Сохраняем игру в базу данных
        saveGameToDatabase(room, roomId);

        // Отправляем результат всем игрокам
        for (const { id, userData, spectator } of getRoomRecipients(room)) {
          if (userData.isConnected && userData.ws) {
            userData.ws.send({
              type: "gameResult",
              gameResult: room.gameState.gameResult,
              gameState: getRecipientGameState(room, id, spectator),
              time: Date.now()
            });
          }
        }

        // Отправляем системное сообщение
        for (const { userData } of getRoomRecipients(room)) {
          if (userData.isConnected && userData.ws) {
            userData.ws.send({
              system: true,
              message: "Black's time expired! White wins!",
              type: "gameEnd"
            });
          }
        }

        return;
      }
    }

    // Отправляем обновленное время всем игрокам
    for (const { userData } of getRoomRecipients(room)) {
      if (userData.isConnected && userData.ws) {
        userData.ws.send({
          type: "timerTick",
          timer: timerState,
          currentPlayer: currentPlayer,
          time: Date.now()
        });
      }
    }
  }, 1000); // Каждую секунду

  roomTimers.set(roomId, timer);
}

// Healthcheck endpoint
app.get('/api/health', () => ({
  status: 'ok',
  timestamp: new Date().toISOString()
}));

// Chess bot endpoint (for Postman/local testing)
app.post('/api/bot/move', async ({ body, set }) => {
  try {
    const fen = body.fen ?? body.moveData?.FEN;
    if (!fen) {
      set.status = 400;
      return {
        success: false,
        error: 'Either fen or moveData.FEN is required',
      };
    }

    const playerMoveUci = body.moveData ? chessBot.roomMoveToUci(body.moveData) : undefined;

    const result = await chessBot.getRoomMove({
      fen,
      difficulty: body.difficulty,
      moveTimeMs: body.moveTimeMs,
    });

    return {
      success: true,
      inputMoveUci: playerMoveUci,
      ...result,
    };
  } catch (error) {
    set.status = 400;
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}, {
  body: t.Object({
    fen: t.Optional(t.String()),
    moveData: t.Optional(t.Object({
      FEN: t.String(),
      from: t.Tuple([t.Number(), t.Number()]),
      to: t.Tuple([t.Number(), t.Number()]),
      figure: t.Object({
        color: t.Union([t.Literal('white'), t.Literal('black')]),
        type: t.Union([
          t.Literal('pawn'),
          t.Literal('bishop'),
          t.Literal('knight'),
          t.Literal('rook'),
          t.Literal('queen'),
          t.Literal('king'),
        ]),
      }),
    })),
    difficulty: t.Optional(t.Union([
      t.Literal('super_easy'),
      t.Literal('easy'),
      t.Literal('medium'),
      t.Literal('hard'),
    ])),
    moveTimeMs: t.Numeric({ minimum: 1 }),
  })
});

// Auth endpoints
// Регистрация пользователя
app.post('/api/auth/signup', async ({ body, set }) => {
  try {
    const signupConsent = recordSignupConsent(body.signupConsent);
    if (!signupConsent) {
      set.status = 400;
      return {
        success: false,
        code: 'SIGNUP_CONSENT_REQUIRED',
        error: 'Consent to the current personal data processing terms is required'
      };
    }

    const { login, password, email } = body;

    // Валидация входных данных
    if (!login || !password || !email) {
      return {
        success: false,
        error: 'Login, password and email are required'
      };
    }

    if (login.length < 3 || login.length > 20) {
      return {
        success: false,
        error: 'Login must be between 3 and 20 characters'
      };
    }

    if (password.length < 6) {
      return {
        success: false,
        error: 'Password must be at least 6 characters'
      };
    }

    // Валидация email
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return {
        success: false,
        error: 'Invalid email format'
      };
    }

    // Проверка уникальности логина
    const existingUserByLogin = await User.findOne({ login: login.toLowerCase() });
    if (existingUserByLogin) {
      return {
        success: false,
        error: 'Login already exists'
      };
    }

    // Проверка уникальности email
    const existingUserByEmail = await User.findOne({ email: email.toLowerCase() });
    if (existingUserByEmail) {
      return {
        success: false,
        error: 'Email already exists'
      };
    }

    // Хешируем пароль
    const hashedPassword = await hashPassword(password);

    // Генерируем токен для подтверждения email
    const emailVerificationToken = crypto.randomBytes(32).toString('hex');

    // Создаем пользователя
    const user = new User({
      login: login.toLowerCase(),
      password: hashedPassword,
      email: email.toLowerCase(),
      signupConsent,
      emailVerified: false,
      emailVerificationToken: emailVerificationToken
    });

    await user.save();

    // Отправляем email с подтверждением
    try {
      await sendVerificationEmail(email.toLowerCase(), login, emailVerificationToken);
    } catch (emailError) {
      console.error('Failed to send verification email:', emailError);
      // Не блокируем регистрацию, если email не отправился
    }

    return {
      success: true,
      message: 'User registered successfully. Please check your email to verify your account.',
      user: {
        id: (user._id as mongoose.Types.ObjectId).toString(),
        login: user.login,
        email: user.email,
        emailVerified: user.emailVerified
      }
    };
  } catch (error: any) {
    console.error('Registration error:', error);
    return {
      success: false,
      error: error.message || 'Registration failed'
    };
  }
}, {
  body: t.Object({
    login: t.String(),
    password: t.String(),
    email: t.String(),
    signupConsent: t.Optional(t.Unknown())
  })
});

// Логин пользователя
app.post('/api/auth/login', async ({ body, request, set }) => {
  try {
    const { login, password } = body;

    // Валидация входных данных
    if (!login || !password) {
      return {
        success: false,
        error: 'Login and password are required'
      };
    }

    // Ищем пользователя
    const user = await User.findOne({ login: login.toLowerCase() });
    if (!user) {
      return {
        success: false,
        error: 'Invalid login or password'
      };
    }

    // Проверяем пароль
    const isPasswordValid = await comparePassword(password, user.password);
    if (!isPasswordValid) {
      return {
        success: false,
        error: 'Invalid login or password'
      };
    }

    if ((user as any).isBlocked) {
      return {
        success: false,
        error: 'Your account is blocked'
      };
    }

    // Проверяем, подтвержден ли email
    if (!user.emailVerified) {
      try {
        const verificationToken = user.emailVerificationToken || crypto.randomBytes(32).toString('hex');

        if (!user.emailVerificationToken) {
          user.emailVerificationToken = verificationToken;
          await user.save();
        }

        await sendVerificationEmail(user.email, user.login, verificationToken);
      } catch (emailError) {
        console.error('Failed to resend verification email on login:', emailError);
      }

      return {
        success: false,
        error: 'Please verify your email before logging in',
        requiresEmailVerification: true
      };
    }

    // Создаем токен
    const userId = (user._id as mongoose.Types.ObjectId).toString();
    const token = await createToken({
      userId: userId,
      login: user.login
    });

    // Сохраняем токен в cookie
    set.headers['Set-Cookie'] = `authToken=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${7 * 24 * 60 * 60}${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`;

    return {
      success: true,
      message: 'Login successful',
      user: {
        id: userId,
        login: user.login,
        email: user.email,
        name: user.name || user.login,
        avatar: user.avatar || '0',
        emailVerified: user.emailVerified
      }
    };
  } catch (error: any) {
    console.error('Login error:', error);
    return {
      success: false,
      error: error.message || 'Login failed'
    };
  }
}, {
  body: t.Object({
    login: t.String(),
    password: t.String()
  })
});

// Проверка текущего пользователя
app.get('/api/auth/me', async ({ headers, set }) => {
  try {
    const cookieHeader = headers.cookie || '';
    const cookies = cookieHeader.split(';').reduce((acc: Record<string, string>, cookie) => {
      const [key, value] = cookie.trim().split('=');
      if (key && value) {
        acc[key] = value;
      }
      return acc;
    }, {});

    const authToken = cookies.authToken;
    if (!authToken) {
      return {
        success: false,
        error: 'Not authenticated'
      };
    }

    const payload = await verifyToken(authToken);
    if (!payload) {
      return {
        success: false,
        error: 'Invalid token'
      };
    }

    const user = await User.findById(payload.userId);
    if (!user) {
      return {
        success: false,
        error: 'User not found'
      };
    }

    if ((user as any).isBlocked) {
      clearAuthCookie(set);
      return {
        success: false,
        error: 'User is blocked'
      };
    }

    markOnline(String(user._id));
    const appearance = (user as any).appearance || {};
    return {
      success: true,
      user: {
        id: (user._id as mongoose.Types.ObjectId).toString(),
        createdAt: user.createdAt,
        login: user.login,
        email: user.email,
        name: user.name || user.login,
        avatar: user.avatar || '0',
        emailVerified: user.emailVerified,
        appearance: {
          chessboardTheme: appearance.chessboardTheme || 'default'
        }
      }
    };
  } catch (error: any) {
    console.error('Auth check error:', error);
    return {
      success: false,
      error: error.message || 'Authentication check failed'
    };
  }
});

// Получение токена для WebSocket подключения
app.get('/api/auth/ws-token', async ({ headers, set }) => {
  try {
    const cookieHeader = headers.cookie || '';
    const cookies = cookieHeader.split(';').reduce((acc: Record<string, string>, cookie) => {
      const [key, value] = cookie.trim().split('=');
      if (key && value) {
        acc[key] = value;
      }
      return acc;
    }, {});

    const authToken = cookies.authToken;
    if (!authToken) {
      return {
        success: false,
        error: 'Not authenticated'
      };
    }

    // Проверяем валидность токена
    const payload = await verifyToken(authToken);
    if (!payload) {
      return {
        success: false,
        error: 'Invalid token'
      };
    }

    const user = await User.findById(payload.userId);
    if (!user) {
      clearAuthCookie(set);
      return {
        success: false,
        error: 'User not found'
      };
    }

    if ((user as any).isBlocked) {
      clearAuthCookie(set);
      return {
        success: false,
        error: 'User is blocked'
      };
    }

    // Возвращаем токен для использования в WebSocket
    return {
      success: true,
      token: authToken,
      userId: payload.userId
    };
  } catch (error: any) {
    console.error('WS token error:', error);
    return {
      success: false,
      error: error.message || 'Failed to get WS token'
    };
  }
});

// Выход из системы
app.post('/api/auth/logout', async ({ headers, set }) => {
  const token = parseCookiesFromHeader(headers.cookie || '').authToken;
  const payload = token && await verifyToken(token);
  if (payload && payload.userId) markOffline(payload.userId);
  // Удаляем cookie, устанавливая его с истекшим сроком действия
  set.headers['Set-Cookie'] = 'authToken=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0';
  return {
    success: true,
    message: 'Logged out successfully'
  };
});

// Обновление профиля пользователя
app.put('/api/auth/profile', async ({ body, headers, set }) => {
  try {
    const { name, avatar, appearance } = body;

    // Получаем токен из cookie
    const cookieHeader = headers.cookie || '';
    const cookies = cookieHeader.split(';').reduce((acc: Record<string, string>, cookie) => {
      const [key, value] = cookie.trim().split('=');
      if (key && value) {
        acc[key] = value;
      }
      return acc;
    }, {});

    const authToken = cookies.authToken;
    if (!authToken) {
      return {
        success: false,
        error: 'Not authenticated'
      };
    }

    const payload = await verifyToken(authToken);
    if (!payload) {
      return {
        success: false,
        error: 'Invalid token'
      };
    }

    const user = await User.findById(payload.userId);
    if (!user) {
      return {
        success: false,
        error: 'User not found'
      };
    }

    if ((user as any).isBlocked) {
      clearAuthCookie(set);
      return {
        success: false,
        error: 'User is blocked'
      };
    }

    // Обновляем поля профиля
    if (name !== undefined) {
      if (name.length > 50) {
        return {
          success: false,
          error: 'Name must be less than 50 characters'
        };
      }
      user.name = name.trim() || undefined;
    }

    if (avatar !== undefined) {
      // Проверяем, что avatar - это валидный ID (0-7)
      const avatarId = parseInt(avatar);
      if (isNaN(avatarId) || avatarId < 0 || avatarId > 7) {
        return {
          success: false,
          error: 'Invalid avatar ID. Must be between 0 and 7'
        };
      }
      user.avatar = avatar.toString();
    }

    if (appearance !== undefined && typeof appearance === 'object') {
      const userAppearance = (user as any).appearance || {};
      if (appearance.chessboardTheme !== undefined) {
        const theme = String(appearance.chessboardTheme).trim();
        if (theme.length <= 50) {
          const nextAppearance = {
            ...userAppearance,
            chessboardTheme: theme || 'default'
          };
          (user as any).appearance = nextAppearance;
          user.markModified('appearance');
        }
      }
    }

    await user.save();

    const savedAppearance = (user as any).appearance || {};
    return {
      success: true,
      message: 'Profile updated successfully',
      user: {
        id: (user._id as mongoose.Types.ObjectId).toString(),
        login: user.login,
        email: user.email,
        name: user.name || user.login,
        avatar: user.avatar || '0',
        emailVerified: user.emailVerified,
        appearance: {
          chessboardTheme: savedAppearance.chessboardTheme || 'default'
        }
      }
    };
  } catch (error: any) {
    console.error('Profile update error:', error);
    return {
      success: false,
      error: error.message || 'Failed to update profile'
    };
  }
}, {
  body: t.Object({
    name: t.Optional(t.String()),
    avatar: t.Optional(t.String()),
    appearance: t.Optional(t.Object({
      chessboardTheme: t.Optional(t.String())
    }))
  })
});

// Получение списка игр текущего пользователя
function ownedGames(userId: mongoose.Types.ObjectId) {
  return { $or: [{ 'whitePlayer.userId': userId }, { 'blackPlayer.userId': userId }] };
}

function personalSolutions(userId: string) {
  return { userId, clean: { $in: [true, false] }, difficulty: { $in: ['easy', 'medium', 'hard'] } };
}

app.get('/api/auth/puzzle-results', async ({ headers, set }) => {
  set.headers['Cache-Control'] = 'private, no-store';
  const user = await getAuthenticatedUserFromHeaders(headers);
  if (!user) return { success: true, results: null };
  const rows = await PuzzleCompletion.find(personalSolutions(user.userId))
    .sort({ solvedAt: -1, _id: -1 }).limit(30).select('clean').lean();
  return { success: true, results: rows.reverse().map(row => row.clean) };
});

app.get('/api/auth/profile-stats', async ({ headers, query, set }) => {
  set.headers['Cache-Control'] = 'private, no-store';
  const user = await getAuthenticatedUserFromHeaders(headers);
  if (!user) {
    set.status = 401;
    return { success: false, error: 'Not authenticated' };
  }

  let days;
  try {
    days = localDays(query.zone || 'UTC');
  } catch {
    set.status = 400;
    return { success: false, error: 'Invalid time zone' };
  }
  // Include the boundary in every time zone, then trim by the player's calendar day.
  const since = new Date(Date.parse(days.start) - DAY);
  if (query.scope === 'recent-puzzle-days') {
    const solutions = PuzzleCompletion.find({
      ...personalSolutions(user.userId), solvedAt: { $gte: since },
    }).sort({ solvedAt: -1 }).select('solvedAt -_id').lean().cursor();
    try {
      const activity = await recentPuzzleDays(solutions, days);
      return { success: true, today: days.today, puzzles: { activity } };
    } finally {
      await solutions.close();
    }
  }
  const filter = ownedGames(new mongoose.Types.ObjectId(user.userId));
  const [total, games, solutions, account] = await Promise.all([
    Game.countDocuments(filter),
    Game.find({ ...filter, endedAt: { $gte: since } })
      .sort({ endedAt: 1, _id: 1 })
      .select('roomId whitePlayer.userId result startedAt endedAt timer vsBot gameMode').lean(),
    PuzzleCompletion.find(personalSolutions(user.userId))
      .select('solvedAt clean difficulty').sort({ solvedAt: 1, _id: 1 }).lean(),
    User.findById(user.userId).select('timedRecords').lean(),
  ]);
  const reports = await GameAnalysis.find({ gameId: { $in: games.map(game => game.roomId) }, status: 'done' })
    .select('gameId result.counters.white.accuracy result.counters.black.accuracy').lean();
  const analyzed = new Map(reports.map(report => [report.gameId, {
    white: report.result?.counters?.white?.accuracy ?? undefined,
    black: report.result?.counters?.black?.accuracy ?? undefined,
  }]));

  return {
    success: true, today: days.today, total,
    games: gameStats(games, user.userId, days, analyzed),
    puzzles: {
      ...puzzleStats(solutions.map(row => ({
        solvedAt: row.solvedAt, clean: row.clean!, difficulty: row.difficulty!,
      })), days),
      timedRecords: account?.timedRecords ?? {},
    },
  };
}, { query: t.Object({
  zone: t.Optional(t.String({ maxLength: 80 })),
  scope: t.Optional(t.Literal('recent-puzzle-days')),
}) });

app.get('/api/auth/my-games', async ({ headers, query, set }) => {
  try {
    set.headers['Cache-Control'] = 'private, no-store';
    const user = await getAuthenticatedUserFromHeaders(headers);
    if (!user) return { success: false, error: 'Not authenticated' };
    const userId = new mongoose.Types.ObjectId(user.userId);
    const page = Math.max(1, parseInt(query.page || '1', 10) || 1);
    const limit = Math.max(1, Math.min(parseInt(query.limit || '10', 10) || 10, 50));
    const skip = (page - 1) * limit;
    const { opponent, from, until } = query;
    const start = Number(from), end = Number(until);
    if ((from || until) && !(Number.isSafeInteger(start) && Number.isSafeInteger(end)
      && start > 0 && end > start && end - start <= 2 * DAY && end <= 8640000000000000)) {
      set.status = 400;
      return { success: false, error: 'Invalid date range' };
    }
    const queryFilter = {
      ...ownedGames(userId),
      ...(opponent === 'bot' || opponent === 'human' ? { vsBot: opponent === 'bot' } : {}),
      ...(from ? { endedAt: { $gte: new Date(start), $lt: new Date(end) } } : {}),
    };

    // Получаем игры с пагинацией
    const games = await Game.find(queryFilter)
      .sort({ endedAt: -1, _id: -1 }) // Новые игры сначала
      .skip(skip)
      .limit(limit)
      .lean();

    // Получаем общее количество игр пользователя
    const total = await Game.countDocuments(queryFilter);

    // Преобразуем ObjectId в строки для ответа
    const gamesResponse = games.map(game => {
      const moveHistory = Array.isArray(game.moveHistory) ? game.moveHistory : [];
      
      // Определяем цвет пользователя в игре
      const userColor = game.whitePlayer?.userId?.toString() === user.userId ? 'white' : 'black';
      const opponent = userColor === 'white' ? game.blackPlayer : game.whitePlayer;
      
      // Определяем результат для пользователя
      let userResult: 'win' | 'loss' | 'draw' = 'draw';
      if (game.result.winColor) {
        if (game.result.winColor === userColor) {
          userResult = 'win';
        } else {
          userResult = 'loss';
        }
      }

      return {
        id: (game._id as mongoose.Types.ObjectId).toString(),
        roomId: game.roomId,
        userColor,
        opponent: {
          userName: opponent?.userName || 'Unknown',
          avatar: opponent?.avatar || '0'
        },
        result: {
          ...game.result,
          userResult
        },
        vsBot: game.vsBot,
        timeControl: gameTimeControl(game, userColor),
        finish: gameFinish(game),
        canAnalyze: !game.excludedFromAnalysis && game.gameMode !== 'twoQueens' && moveHistory.length > 0,
        moveCount: moveHistory.length,
        startedAt: game.startedAt,
        endedAt: game.endedAt
      };
    });

    return {
      success: true,
      games: gamesResponse,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit)
      }
    };
  } catch (error: any) {
    console.error('Get my games error:', error);
    return {
      success: false,
      error: error.message || 'Failed to get games'
    };
  }
}, {
  query: t.Object({
    page: t.Optional(t.String()),
    limit: t.Optional(t.String()),
    opponent: t.Optional(t.String()),
    from: t.Optional(t.String()),
    until: t.Optional(t.String())
  })
});

app.get('/api/auth/my-tournaments', async ({ headers, query }) => {
  try {
    const authUser = await getAuthenticatedUserFromHeaders(headers as Record<string, string | undefined>);
    if (!authUser) {
      return {
        success: false,
        error: 'Not authenticated'
      };
    }

    const pageParam = typeof query === 'object' && query !== null && 'page' in query ? query.page : undefined;
    const limitParam = typeof query === 'object' && query !== null && 'limit' in query ? query.limit : undefined;
    const page = parseInt(String(pageParam || '1')) || 1;
    const limit = Math.min(parseInt(String(limitParam || '10')) || 10, 50);
    const skip = (page - 1) * limit;
    const userId = new mongoose.Types.ObjectId(authUser.userId);

    const queryFilter = {
      'participants.userId': userId
    };

    const tournaments = await Tournament.find(queryFilter)
      .sort({ updatedAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean();
    const total = await Tournament.countDocuments(queryFilter);

    const tournamentsResponse = tournaments.map((tournament: any) => {
      const firstRound = Array.isArray(tournament.rounds) ? tournament.rounds[0] : undefined;
      const lastCompletedRound = Array.isArray(tournament.rounds)
        ? [...tournament.rounds].reverse().find((round: any) => round.endedAt)
        : undefined;

      return {
        id: (tournament._id as mongoose.Types.ObjectId).toString(),
        title: tournament.title,
        status: tournament.status,
        roundsCount: tournament.roundsCount,
        playedAt: firstRound?.startedAt || tournament.startAt || tournament.createdAt,
        endedAt: lastCompletedRound?.endedAt || null,
        createdAt: tournament.createdAt
      };
    });

    return {
      success: true,
      tournaments: tournamentsResponse,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit)
      }
    };
  } catch (error: any) {
    console.error('Get my tournaments error:', error);
    return {
      success: false,
      error: error.message || 'Failed to get tournaments'
    };
  }
}, {
  query: t.Object({
    page: t.Optional(t.String()),
    limit: t.Optional(t.String())
  })
});

// Подтверждение email
app.post('/api/auth/verify-email', async ({ body }) => {
  try {
    const { token } = body;

    if (!token) {
      return {
        success: false,
        error: 'Verification token is required'
      };
    }

    // Ищем пользователя с данным токеном подтверждения
    const user = await User.findOne({ emailVerificationToken: token });

    if (!user) {
      return {
        success: false,
        error: 'Invalid verification token'
      };
    }

    // Если email уже подтвержден
    if (user.emailVerified) {
      return {
        success: true,
        message: 'Email already verified'
      };
    }

    // Подтверждаем email
    user.emailVerified = true;
    user.emailVerificationToken = undefined;
    await user.save();

    return {
      success: true,
      message: 'Email verified successfully'
    };
  } catch (error: any) {
    console.error('Email verification error:', error);
    return {
      success: false,
      error: error.message || 'Email verification failed'
    };
  }
}, {
  body: t.Object({
    token: t.String()
  })
});

// Запрос на восстановление пароля
app.post('/api/auth/forgot-password', async ({ body }) => {
  try {
    const { email } = body;

    // Валидация входных данных
    if (!email) {
      return {
        success: false,
        error: 'Email is required'
      };
    }

    // Ищем пользователя по email
    const user = await User.findOne({ email: email.toLowerCase() });
    
    // Для безопасности не сообщаем, существует ли пользователь
    if (!user) {
      return {
        success: true,
        message: 'If a user with this email exists, a password reset link has been sent'
      };
    }

    // Генерируем токен восстановления пароля
    const resetToken = crypto.randomBytes(32).toString('hex');
    const resetTokenExpires = new Date(Date.now() + 3600000); // 1 час

    // Сохраняем токен в базе данных
    user.resetPasswordToken = resetToken;
    user.resetPasswordExpires = resetTokenExpires;
    await user.save();

    // Отправляем email с токеном восстановления
    try {
      await sendPasswordResetEmail(user.email, user.login, resetToken);
    } catch (emailError) {
      console.error('Failed to send password reset email:', emailError);
      // Очищаем токен, если email не отправился
      user.resetPasswordToken = undefined;
      user.resetPasswordExpires = undefined;
      await user.save();
      
      return {
        success: false,
        error: 'Failed to send password reset email'
      };
    }

    return {
      success: true,
      message: 'If a user with this email exists, a password reset link has been sent'
    };
  } catch (error: any) {
    console.error('Forgot password error:', error);
    return {
      success: false,
      error: error.message || 'Failed to process password reset request'
    };
  }
}, {
  body: t.Object({
    email: t.String()
  })
});

// Сброс пароля с использованием токена
app.post('/api/auth/reset-password', async ({ body }) => {
  try {
    const { token, newPassword } = body;

    // Валидация входных данных
    if (!token || !newPassword) {
      return {
        success: false,
        error: 'Token and new password are required'
      };
    }

    if (newPassword.length < 6) {
      return {
        success: false,
        error: 'Password must be at least 6 characters'
      };
    }

    // Ищем пользователя с валидным токеном
    const user = await User.findOne({
      resetPasswordToken: token,
      resetPasswordExpires: { $gt: new Date() }
    });

    if (!user) {
      return {
        success: false,
        error: 'Invalid or expired reset token'
      };
    }

    // Хешируем новый пароль
    const hashedPassword = await hashPassword(newPassword);

    // Обновляем пароль и очищаем токен восстановления
    user.password = hashedPassword;
    user.resetPasswordToken = undefined;
    user.resetPasswordExpires = undefined;
    await user.save();

    return {
      success: true,
      message: 'Password has been reset successfully'
    };
  } catch (error: any) {
    console.error('Reset password error:', error);
    return {
      success: false,
      error: error.message || 'Failed to reset password'
    };
  }
}, {
  body: t.Object({
    token: t.String(),
    newPassword: t.String()
  })
});

// Отправка тестового сообщения на email
app.post('/api/auth/test-email', async ({ body }) => {
  try {
    const { email } = body;

    // Валидация входных данных
    if (!email) {
      return {
        success: false,
        error: 'Email is required'
      };
    }

    // Валидация формата email
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return {
        success: false,
        error: 'Invalid email format'
      };
    }

    // Отправляем тестовое сообщение
    try {
      await sendTestEmail(email.toLowerCase());
      return {
        success: true,
        message: `Test email sent successfully to ${email}`
      };
    } catch (emailError: any) {
      console.error('Failed to send test email:', emailError);
      return {
        success: false,
        error: emailError.message || 'Failed to send test email'
      };
    }
  } catch (error: any) {
    console.error('Test email error:', error);
    return {
      success: false,
      error: error.message || 'Failed to process test email request'
    };
  }
}, {
  body: t.Object({
    email: t.String()
  })
});

// Metrics endpoint
app.get('/api/metrics', () => {
  updateMetrics();
  return {
    ...metrics,
    timestamp: new Date().toISOString(),
    uptime: process.uptime()
  };
});

app.get('/api/admin/games/live', ({ headers, set }) => {
  if (!hasAdminAccess(headers)) {
    set.status = 401;
    return { success: false, error: 'Unauthorized' };
  }

  set.headers['Cache-Control'] = 'no-store';
  const games = [];
  for (const [roomId, room] of rooms) {
    if (!isLiveGame(room)) continue;
    games.push({
      roomId,
      white: spectatorPlayer(room, 'white')?.userName,
      black: spectatorPlayer(room, 'black')?.userName,
      startedVia: room.startedVia,
      startedAt: room.gameStartedAt?.getTime() ?? 0,
      ply: room.gameState.moveHistory.length,
      turn: room.gameState.currentPlayer,
      spectators: room.spectators.size,
    });
  }
  games.sort((a, b) => b.startedAt - a.startedAt);
  return { success: true, games };
});

app.get('/api/admin/stats/games', async ({ headers, set }) => {
  if (!hasAdminAccess(headers)) {
    set.status = 401;
    return {
      success: false,
      error: 'Unauthorized'
    };
  }

  try {
    const gamesWithResult = await Game.countDocuments({ 'result.resultType': { $exists: true } });
    const gamesWithoutResult = getOngoingGamesCount();

    return {
      success: true,
      stats: {
        totalGames: gamesWithResult + gamesWithoutResult,
        gamesWithResult,
        gamesWithoutResult
      }
    };
  } catch (error: any) {
    console.error('Admin games stats error:', error);
    set.status = 500;
    return {
      success: false,
      error: error.message || 'Failed to get admin games stats'
    };
  }
});

registerClockStats(app, hasAdminAccess);
registerFriendshipStats(app, hasAdminAccess);

app.get('/api/admin/stats/games/daily', async ({ headers, query, set }) => {
  if (!hasAdminAccess(headers)) {
    set.status = 401;
    return { success: false, error: 'Unauthorized' };
  }

  const { period = 'month' } = query;
  if (!isStatsPeriod(period)) {
    set.status = 400;
    return { success: false, error: 'Invalid games stats period' };
  }

  try {
    return { success: true, days: await getDailyGameCounts(period) };
  } catch (error) {
    console.error('Admin daily games stats error:', error);
    set.status = 500;
    return { success: false, error: 'Failed to get daily games stats' };
  }
});

app.get('/api/admin/stats/players/daily', async ({ headers, query, set }) => {
  if (!hasAdminAccess(headers)) {
    set.status = 401;
    return { success: false, error: 'Unauthorized' };
  }

  const { period = 'month' } = query;
  if (!isStatsPeriod(period)) {
    set.status = 400;
    return { success: false, error: 'Invalid players stats period' };
  }

  try {
    return { success: true, days: await getDailyPlayerCounts(period) };
  } catch (error) {
    console.error('Admin daily players stats error:', error);
    set.status = 500;
    return { success: false, error: 'Failed to get daily players stats' };
  }
});

app.get('/api/admin/stats/puzzles/daily', async ({ headers, query, set }) => {
  if (!hasAdminAccess(headers)) {
    set.status = 401;
    return { success: false, error: 'Unauthorized' };
  }

  const { period = 'month' } = query;
  if (!isStatsPeriod(period)) {
    set.status = 400;
    return { success: false, error: 'Invalid puzzles stats period' };
  }

  try {
    return { success: true, days: await getDailyPuzzleCounts(period) };
  } catch (error) {
    console.error('Admin daily puzzles stats error:', error);
    set.status = 500;
    return { success: false, error: 'Failed to get daily puzzles stats' };
  }
});

app.get('/api/admin/stats/analyses/daily', async ({ headers, query, set }) => {
  if (!hasAdminAccess(headers)) {
    set.status = 401;
    return { success: false, error: 'Unauthorized' };
  }

  const { period = 'month' } = query;
  if (!isStatsPeriod(period)) {
    set.status = 400;
    return { success: false, error: 'Invalid analysis stats period' };
  }

  try {
    return { success: true, days: await getDailyAnalysisCounts(period) };
  } catch (error) {
    console.error('Admin daily analysis stats error:', error);
    set.status = 500;
    return { success: false, error: 'Failed to get daily analysis stats' };
  }
});

app.get('/api/admin/stats/retention', async ({ headers, set }) => {
  if (!hasAdminAccess(headers)) {
    set.status = 401;
    return { success: false, error: 'Unauthorized' };
  }

  try {
    return { success: true, weeks: await getWeeklyPlayerRetention() };
  } catch (error) {
    console.error('Admin player retention error:', error);
    set.status = 500;
    return { success: false, error: 'Failed to get player retention' };
  }
});

app.get('/api/admin/stats/users', async ({ headers, set }) => {
  if (!hasAdminAccess(headers)) {
    set.status = 401;
    return {
      success: false,
      error: 'Unauthorized'
    };
  }

  try {
    const totalRegisteredUsers = await User.countDocuments({});
    return {
      success: true,
      stats: {
        totalRegisteredUsers
      }
    };
  } catch (error: any) {
    console.error('Admin users stats error:', error);
    set.status = 500;
    return {
      success: false,
      error: error.message || 'Failed to get admin users stats'
    };
  }
});

app.get('/api/admin/stats/overview', async ({ headers, set }) => {
  if (!hasAdminAccess(headers)) {
    set.status = 401;
    return {
      success: false,
      error: 'Unauthorized'
    };
  }

  try {
    const [gamesWithResult, totalRegisteredUsers, totalGameAnalyses, uniqueAnalysisViewerKeys, playedOnlineTournaments, quickPlayAttempts] = await Promise.all([
      Game.countDocuments({ 'result.resultType': { $exists: true } }),
      User.countDocuments({}),
      GameAnalysis.countDocuments({}),
      GameAnalysis.distinct('uniqueViewerKeys'),
      Tournament.countDocuments(playedTournamentFilter),
      countQuickPlayAttempts(),
    ]);
    const gamesWithoutResult = getOngoingGamesCount();

    return {
      success: true,
      stats: {
        totalGames: gamesWithResult + gamesWithoutResult,
        gamesWithResult,
        gamesWithoutResult,
        totalRegisteredUsers,
        totalGameAnalyses,
        uniqueAnalysisViewers: uniqueAnalysisViewerKeys.filter(Boolean).length,
        playedOnlineTournaments,
        quickPlayAttempts,
      }
    };
  } catch (error: any) {
    console.error('Admin overview stats error:', error);
    set.status = 500;
    return {
      success: false,
      error: error.message || 'Failed to get admin overview stats'
    };
  }
});

app.get('/api/admin/tournaments', async ({ headers, query, set }) => {
  if (!hasAdminAccess(headers)) {
    set.status = 401;
    return { success: false, error: 'Unauthorized' };
  }

  try {
    const { page, limit } = adminTournamentPagination(query);
    const [total, tournaments] = await Promise.all([
      Tournament.countDocuments(playedTournamentFilter),
      Tournament.find(playedTournamentFilter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .select('title participants.id rounds.matches.status rounds.matches.result rounds.matches.endedAt rounds.endedAt roundsCount timeControl createdAt')
        .lean()
    ]);
    return {
      success: true,
      tournaments: tournaments.map(adminTournamentSummary),
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) }
    };
  } catch (error: any) {
    console.error('Admin tournaments list error:', error);
    set.status = 500;
    return { success: false, error: error.message || 'Failed to get admin tournaments' };
  }
});

app.get('/api/admin/analyses', async ({ headers, query, set }) => {
  if (!hasAdminAccess(headers)) {
    set.status = 401;
    return {
      success: false,
      error: 'Unauthorized'
    };
  }

  try {
    const limit = Math.max(1, Math.min(Number((query as any)?.limit) || 20, 100));
    const analyses = await GameAnalysis.find({})
      .sort({ createdAt: -1 })
      .limit(limit)
      .select('gameId status progressCurrent progressTotal startedAt finishedAt createdAt updatedAt error result.summary.bestMoveText result.summary.keyMomentPly')
      .lean();

    return {
      success: true,
      analyses: analyses.map((analysis: any) => ({
        id: analysis._id?.toString(),
        gameId: analysis.gameId,
        status: analysis.status,
        progressCurrent: analysis.progressCurrent || 0,
        progressTotal: analysis.progressTotal || 0,
        startedAt: analysis.startedAt,
        finishedAt: analysis.finishedAt || null,
        createdAt: analysis.createdAt,
        updatedAt: analysis.updatedAt,
        error: analysis.error || null,
        bestMoveText: analysis.result?.summary?.bestMoveText || null,
        keyMomentPly: analysis.result?.summary?.keyMomentPly || null
      }))
    };
  } catch (error: any) {
    console.error('Admin analyses list error:', error);
    set.status = 500;
    return {
      success: false,
      error: error.message || 'Failed to get admin analyses'
    };
  }
});

registerPuzzleDeletion(app, hasAdminAccess);

app.get('/api/admin/puzzles', async ({ headers, query, set }) => {
  if (!hasAdminAccess(headers)) {
    set.status = 401;
    return {
      success: false,
      error: 'Unauthorized'
    };
  }

  try {
    const page = Math.max(1, Number((query as any)?.page) || 1);
    const limit = Math.max(1, Math.min(Number((query as any)?.limit) || 50, 100));
    const status = String((query as any)?.status || 'all');
    const blocked = String((query as any)?.blocked || 'all');
    const skip = (page - 1) * limit;
    const filter: any = {};

    if (['draft', 'published', 'rejected'].includes(status)) {
      filter.status = status;
    }

    if (blocked === 'blocked') {
      filter.isBlocked = true;
    } else if (blocked === 'active') {
      filter.isBlocked = { $ne: true };
    }

    const [puzzles, total, unfilteredTotal] = await Promise.all([
      Puzzle.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .select('sourceGameId sourcePly initialFEN sideToMove solution difficulty themes status likesCount dislikesCount isBlocked blockedAt blockedReason createdAt')
        .lean(),
      Puzzle.countDocuments(filter),
      Object.keys(filter).length ? Puzzle.countDocuments({}) : undefined,
    ]);

    return {
      success: true,
      totalPuzzles: unfilteredTotal ?? total,
      puzzles: puzzles.map((puzzle: any) => ({
        id: puzzle._id?.toString(),
        sourceGameId: puzzle.sourceGameId,
        sourcePly: puzzle.sourcePly,
        initialFEN: puzzle.initialFEN,
        sideToMove: puzzle.sideToMove,
        solutionLength: Array.isArray(puzzle.solution) ? puzzle.solution.length : 0,
        difficulty: puzzle.difficulty,
        themes: puzzle.themes || [],
        status: puzzle.status,
        likesCount: puzzle.likesCount || 0,
        dislikesCount: puzzle.dislikesCount || 0,
        isBlocked: Boolean(puzzle.isBlocked),
        blockedAt: puzzle.blockedAt || null,
        blockedReason: puzzle.blockedReason || null,
        createdAt: puzzle.createdAt,
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  } catch (error: any) {
    console.error('Admin puzzles error:', error);
    set.status = 500;
    return {
      success: false,
      error: error.message || 'Failed to get admin puzzles'
    };
  }
});

app.post('/api/admin/puzzles/import', async ({ headers, body, set }) => {
  if (!hasAdminAccess(headers)) {
    set.status = 401;
    return {
      success: false,
      error: 'Unauthorized'
    };
  }

  try {
    const payload = body as any;
    const rawPuzzles = Array.isArray(payload?.puzzles) ? payload.puzzles : null;
    const statusOverride = normalizePuzzleStatus(payload?.status);

    if (!rawPuzzles) {
      set.status = 400;
      return { success: false, error: 'Body must contain puzzles array' };
    }

    const errors: Array<{ index: number; sourceGameId?: string; error: string }> = [];
    let importedCount = 0;
    let duplicateCount = 0;
    let invalidCount = 0;

    for (const [index, rawPuzzle] of rawPuzzles.entries()) {
      const sourceGameId = typeof rawPuzzle?.sourceGameId === 'string' && rawPuzzle.sourceGameId.trim()
        ? rawPuzzle.sourceGameId.trim()
        : createImportedPuzzleSourceId(rawPuzzle?.initialFEN, index);
      const sourcePly = Number.isInteger(rawPuzzle?.sourcePly) ? rawPuzzle.sourcePly : index;
      const initialFEN = typeof rawPuzzle?.initialFEN === 'string' ? rawPuzzle.initialFEN.trim() : '';
      const solution = Array.isArray(rawPuzzle?.solution) ? rawPuzzle.solution as IPuzzleMoveData[] : [];

      if (!initialFEN || solution.length === 0) {
        invalidCount += 1;
        errors.push({ index, sourceGameId, error: 'Missing initialFEN or solution' });
        continue;
      }

      if (!isPuzzleSolutionPlayable(initialFEN, solution)) {
        invalidCount += 1;
        errors.push({ index, sourceGameId, error: 'Puzzle solution is not playable from initialFEN' });
        continue;
      }

      const sideToMove = rawPuzzle?.sideToMove === 'black' ? 'black' : 'white';
      const difficulty = ['easy', 'medium', 'hard'].includes(rawPuzzle?.difficulty) ? rawPuzzle.difficulty : 'medium';
      const status = statusOverride || normalizePuzzleStatus(rawPuzzle?.status) || 'draft';
      const engineMeta = rawPuzzle?.engineMeta || {};

      const result = await Puzzle.updateOne(
        { sourceGameId, sourcePly },
        {
          $setOnInsert: {
            sourceGameId,
            sourcePly,
            initialFEN,
            sideToMove,
            solution,
            difficulty,
            themes: Array.isArray(rawPuzzle?.themes) ? rawPuzzle.themes.filter((theme: unknown) => typeof theme === 'string') : ['tactic'],
            status,
            likesCount: 0,
            dislikesCount: 0,
            isBlocked: false,
            engineMeta: {
              name: typeof engineMeta.name === 'string' ? engineMeta.name : 'stockfish',
              depth: typeof engineMeta.depth === 'number' ? engineMeta.depth : undefined,
              moveTimeMs: typeof engineMeta.moveTimeMs === 'number' ? engineMeta.moveTimeMs : 150,
              multiPv: typeof engineMeta.multiPv === 'number' ? engineMeta.multiPv : 3,
              bestMoveScoreCp: typeof engineMeta.bestMoveScoreCp === 'number' ? engineMeta.bestMoveScoreCp : 0,
              secondMoveScoreCp: typeof engineMeta.secondMoveScoreCp === 'number' ? engineMeta.secondMoveScoreCp : undefined,
            },
          },
        },
        { upsert: true, runValidators: true },
      );

      if (result.upsertedCount > 0) {
        importedCount += 1;
      } else {
        duplicateCount += 1;
      }
    }

    return {
      success: true,
      importedCount,
      duplicateCount,
      invalidCount,
      totalCount: rawPuzzles.length,
      errors: errors.slice(0, 20),
    };
  } catch (error: any) {
    console.error('Admin puzzle import error:', error);
    set.status = 500;
    return { success: false, error: error.message || 'Failed to import puzzles' };
  }
});

app.patch('/api/admin/puzzles/:id/block', async ({ headers, params, body, set }) => {
  if (!hasAdminAccess(headers)) {
    set.status = 401;
    return {
      success: false,
      error: 'Unauthorized'
    };
  }

  try {
    const { id } = params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      set.status = 400;
      return { success: false, error: 'Invalid puzzle ID' };
    }

    const reason = typeof (body as any)?.reason === 'string' ? (body as any).reason.trim() : '';
    const puzzle = await Puzzle.findByIdAndUpdate(
      id,
      {
        $set: {
          isBlocked: true,
          blockedAt: new Date(),
          blockedReason: reason || undefined,
        },
      },
      { new: true },
    ).lean();

    if (!puzzle) {
      set.status = 404;
      return { success: false, error: 'Puzzle not found' };
    }

    return { success: true };
  } catch (error: any) {
    console.error('Admin block puzzle error:', error);
    set.status = 500;
    return { success: false, error: error.message || 'Failed to block puzzle' };
  }
}, {
  body: t.Object({
    reason: t.Optional(t.String()),
  })
});

app.patch('/api/admin/puzzles/:id/unblock', async ({ headers, params, set }) => {
  if (!hasAdminAccess(headers)) {
    set.status = 401;
    return {
      success: false,
      error: 'Unauthorized'
    };
  }

  try {
    const { id } = params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      set.status = 400;
      return { success: false, error: 'Invalid puzzle ID' };
    }

    const puzzle = await Puzzle.findByIdAndUpdate(
      id,
      {
        $set: { isBlocked: false },
        $unset: { blockedAt: '', blockedReason: '' },
      },
      { new: true },
    ).lean();

    if (!puzzle) {
      set.status = 404;
      return { success: false, error: 'Puzzle not found' };
    }

    return { success: true };
  } catch (error: any) {
    console.error('Admin unblock puzzle error:', error);
    set.status = 500;
    return { success: false, error: error.message || 'Failed to unblock puzzle' };
  }
});

app.get('/api/admin/users', async ({ headers, query, set }) => {
  if (!hasAdminAccess(headers)) {
    set.status = 401;
    return {
      success: false,
      error: 'Unauthorized'
    };
  }

  try {
    const pageParam = typeof query === 'object' && query !== null && 'page' in query ? query.page : undefined;
    const limitParam = typeof query === 'object' && query !== null && 'limit' in query ? query.limit : undefined;
    const searchParam = typeof query === 'object' && query !== null && 'search' in query ? query.search : undefined;
    const blockedParam = typeof query === 'object' && query !== null && 'blocked' in query ? query.blocked : undefined;
    const verifiedParam = typeof query === 'object' && query !== null && 'verified' in query ? query.verified : undefined;

    const page = Math.max(parseInt(String(pageParam || '1')) || 1, 1);
    const limit = Math.min(Math.max(parseInt(String(limitParam || '20')) || 20, 1), 100);
    const skip = (page - 1) * limit;
    const search = String(searchParam || '').trim();
    const blocked = String(blockedParam || 'all').toLowerCase();
    const verified = String(verifiedParam || 'all').toLowerCase();

    const filter: any = {};

    if (blocked === 'blocked') {
      filter.isBlocked = true;
    } else if (blocked === 'active') {
      filter.isBlocked = { $ne: true };
    }

    if (verified === 'verified') {
      filter.emailVerified = true;
    } else if (verified === 'unverified') {
      filter.emailVerified = false;
    }

    if (search) {
      const regex = new RegExp(search, 'i');
      filter.$or = [
        { login: regex },
        { email: regex },
        { name: regex }
      ];
    }

    const [users, total] = await Promise.all([
      User.find(filter)
        .select('+signupConsent')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      User.countDocuments(filter)
    ]);

    const userIds = users.map((user) => user._id as mongoose.Types.ObjectId);
    let gamesPlayedByUserId = new Map<string, number>();

    if (userIds.length > 0) {
      const gamesPlayedStats = await Game.aggregate<{
        _id: mongoose.Types.ObjectId;
        gamesPlayed: number;
      }>([
        {
          $match: {
            $or: [
              { 'whitePlayer.userId': { $in: userIds } },
              { 'blackPlayer.userId': { $in: userIds } }
            ]
          }
        },
        {
          $project: {
            participants: ['$whitePlayer.userId', '$blackPlayer.userId']
          }
        },
        { $unwind: '$participants' },
        {
          $match: {
            participants: { $in: userIds }
          }
        },
        {
          $group: {
            _id: '$participants',
            gamesPlayed: { $sum: 1 }
          }
        }
      ]);

      gamesPlayedByUserId = new Map(
        gamesPlayedStats.map((item) => [item._id.toString(), item.gamesPlayed])
      );
    }

    return {
      success: true,
      users: users.map((user) =>
        formatAdminUser(
          user,
          gamesPlayedByUserId.get((user._id as mongoose.Types.ObjectId).toString()) ?? 0
        )
      ),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit)
      }
    };
  } catch (error: any) {
    console.error('Admin users list error:', error);
    set.status = 500;
    return {
      success: false,
      error: error.message || 'Failed to get users'
    };
  }
}, {
  query: t.Object({
    page: t.Optional(t.String()),
    limit: t.Optional(t.String()),
    search: t.Optional(t.String()),
    blocked: t.Optional(t.String()),
    verified: t.Optional(t.String())
  })
});

app.get('/api/admin/users/:id', async ({ headers, params, set }) => {
  if (!hasAdminAccess(headers)) {
    set.status = 401;
    return {
      success: false,
      error: 'Unauthorized'
    };
  }

  try {
    const user = await User.findById(params.id).select('+signupConsent');
    if (!user) {
      set.status = 404;
      return {
        success: false,
        error: 'User not found'
      };
    }

    return {
      success: true,
      user: formatAdminUser(user)
    };
  } catch (error: any) {
    console.error('Admin user details error:', error);
    set.status = 500;
    return {
      success: false,
      error: error.message || 'Failed to get user'
    };
  }
}, {
  params: t.Object({
    id: t.String()
  })
});

app.patch('/api/admin/users/:id', async ({ headers, params, body, set }) => {
  if (!hasAdminAccess(headers)) {
    set.status = 401;
    return {
      success: false,
      error: 'Unauthorized'
    };
  }

  try {
    const user = await User.findById(params.id).select('+signupConsent');
    if (!user) {
      set.status = 404;
      return {
        success: false,
        error: 'User not found'
      };
    }

    const updateData: Record<string, any> = {};

    if (body.name !== undefined) {
      const normalizedName = body.name.trim();
      updateData.name = normalizedName || undefined;
    }

    if (body.avatar !== undefined) {
      updateData.avatar = body.avatar.trim() || '0';
    }

    if (body.emailVerified !== undefined) {
      updateData.emailVerified = body.emailVerified;
      if (body.emailVerified) {
        updateData.emailVerificationToken = undefined;
      }
    }

    Object.assign(user, updateData);
    await user.save();

    return {
      success: true,
      message: 'User updated',
      user: formatAdminUser(user)
    };
  } catch (error: any) {
    console.error('Admin update user error:', error);
    set.status = 500;
    return {
      success: false,
      error: error.message || 'Failed to update user'
    };
  }
}, {
  params: t.Object({
    id: t.String()
  }),
  body: t.Object({
    name: t.Optional(t.String()),
    avatar: t.Optional(t.String()),
    emailVerified: t.Optional(t.Boolean())
  })
});

app.patch('/api/admin/users/:id/resend-verification', async ({ headers, params, set }) => {
  if (!hasAdminAccess(headers)) {
    set.status = 401;
    return {
      success: false,
      error: 'Unauthorized'
    };
  }

  try {
    const user = await User.findById(params.id).select('+signupConsent');
    if (!user) {
      set.status = 404;
      return {
        success: false,
        error: 'User not found'
      };
    }

    if (user.emailVerified) {
      set.status = 400;
      return {
        success: false,
        error: 'Email already verified'
      };
    }

    const verificationToken = user.emailVerificationToken || crypto.randomBytes(32).toString('hex');
    if (!user.emailVerificationToken) {
      user.emailVerificationToken = verificationToken;
      await user.save();
    }

    await sendVerificationEmail(user.email, user.login, verificationToken);

    return {
      success: true,
      message: 'Verification email sent',
      user: formatAdminUser(user)
    };
  } catch (error: any) {
    console.error('Admin resend verification error:', error);
    set.status = 500;
    return {
      success: false,
      error: error.message || 'Failed to resend verification email'
    };
  }
}, {
  params: t.Object({
    id: t.String()
  })
});

app.patch('/api/admin/users/:id/block', async ({ headers, params, body, set }) => {
  if (!hasAdminAccess(headers)) {
    set.status = 401;
    return {
      success: false,
      error: 'Unauthorized'
    };
  }

  try {
    const user = await User.findById(params.id).select('+signupConsent');
    if (!user) {
      set.status = 404;
      return {
        success: false,
        error: 'User not found'
      };
    }

    user.set({
      isBlocked: true,
      blockedReason: body.reason?.trim() || null,
      blockedAt: new Date()
    });
    await user.save();

    return {
      success: true,
      message: 'User blocked',
      user: formatAdminUser(user)
    };
  } catch (error: any) {
    console.error('Admin block user error:', error);
    set.status = 500;
    return {
      success: false,
      error: error.message || 'Failed to block user'
    };
  }
}, {
  params: t.Object({
    id: t.String()
  }),
  body: t.Object({
    reason: t.Optional(t.String())
  })
});

app.patch('/api/admin/users/:id/unblock', async ({ headers, params, set }) => {
  if (!hasAdminAccess(headers)) {
    set.status = 401;
    return {
      success: false,
      error: 'Unauthorized'
    };
  }

  try {
    const user = await User.findById(params.id).select('+signupConsent');
    if (!user) {
      set.status = 404;
      return {
        success: false,
        error: 'User not found'
      };
    }

    user.set({
      isBlocked: false,
      blockedReason: null,
      blockedAt: null
    });
    await user.save();

    return {
      success: true,
      message: 'User unblocked',
      user: formatAdminUser(user)
    };
  } catch (error: any) {
    console.error('Admin unblock user error:', error);
    set.status = 500;
    return {
      success: false,
      error: error.message || 'Failed to unblock user'
    };
  }
}, {
  params: t.Object({
    id: t.String()
  })
});

app.delete('/api/admin/users/:id', async ({ headers, params, set }) => {
  if (!hasAdminAccess(headers)) {
    set.status = 401;
    return {
      success: false,
      error: 'Unauthorized'
    };
  }

  try {
    const anonymizedGames = mongoose.isObjectIdOrHexString(params.id)
      ? await deleteUserAndAnonymizeGames(new mongoose.Types.ObjectId(params.id))
      : null;
    if (anonymizedGames === null) {
      set.status = 404;
      return {
        success: false,
        error: 'User not found'
      };
    }

    return {
      success: true,
      message: 'User deleted',
      anonymizedGames,
      deletedUserId: params.id
    };
  } catch (error: any) {
    console.error('Admin delete user error:', error);
    set.status = 500;
    return {
      success: false,
      error: error.message || 'Failed to delete user'
    };
  }
}, {
  params: t.Object({
    id: t.String()
  })
});

app.post('/api/random-match/join', async ({ body, headers, set }) => {
  try {
    let payload: any = {};
    if (typeof body === 'string') {
      try {
        payload = JSON.parse(body);
      } catch (error) {
        payload = {};
      }
    } else if (body && typeof body === 'object') {
      payload = body;
    }

    const participantId = await getRandomMatchParticipant(
      headers as Record<string, string | undefined>,
      payload.guestId
    );
    if (!participantId) {
      set.status = 400;
      return {
        success: false,
        error: 'Missing guestId for anonymous queue join'
      };
    }

    const timeControl = getRandomMatchTimeConfig(payload.timeMinutes, payload.incrementSeconds);
    const connectionId = normalizeGuestId(payload.connectionId) ?? undefined;
    if (randomMatchQueue.join(timeControl, participantId, connectionId)) {
      // Analytics failures must not strand either player after a match.
      await recordQuickPlayAttempt(payload.attemptId).catch(error => console.error('Quick play counter:', error));
    }
    return randomMatchQueue.status(timeControl, participantId, connectionId);
  } catch (error: any) {
    console.error('Random match join error:', error);
    set.status = 500;
    return {
      success: false,
      error: error.message || 'Failed to join random match queue'
    };
  }
});

app.post('/api/tournaments', async ({ body, headers, set }) => {
  try {
    const requestHeaders = headers as Record<string, string | undefined>;
    const authUser = await getAuthenticatedUserFromHeaders(requestHeaders);

    const title = normalizeTournamentTitle((body as any)?.title);
    const roundsCountRaw = Number((body as any)?.roundsCount);
    const roundsCount = Number.isFinite(roundsCountRaw)
      ? Math.max(1, Math.min(Math.floor(roundsCountRaw), TOURNAMENT_MAX_ROUNDS))
      : 5;
    const rawTimeMinutes = Number((body as any)?.timeMinutes);
    const rawIncrementSeconds = Number((body as any)?.incrementSeconds);
    const timeMinutes = Number.isFinite(rawTimeMinutes) && rawTimeMinutes > 0
      ? Math.min(Math.floor(rawTimeMinutes), 120)
      : 10;
    const incrementSeconds = Number.isFinite(rawIncrementSeconds) && rawIncrementSeconds >= 0
      ? Math.min(Math.floor(rawIncrementSeconds), 100)
      : 0;
    const rawRoundDelaySeconds = Number((body as any)?.roundDelaySeconds);
    const roundDelaySeconds = Number.isFinite(rawRoundDelaySeconds)
      ? Math.max(
        TOURNAMENT_MIN_ROUND_DELAY_SECONDS,
        Math.min(Math.floor(rawRoundDelaySeconds), TOURNAMENT_MAX_ROUND_DELAY_SECONDS)
      )
      : TOURNAMENT_NEXT_ROUND_DELAY_SECONDS;
    const coffeeBreakEnabled = Boolean((body as any)?.coffeeBreak?.enabled);
    const rawCoffeeBreakAfterRound = Number((body as any)?.coffeeBreak?.afterRound);
    const coffeeBreakAfterRound = Number.isFinite(rawCoffeeBreakAfterRound)
      ? Math.max(1, Math.min(Math.floor(rawCoffeeBreakAfterRound), roundsCount))
      : 1;
    const rawCoffeeBreakDurationMinutes = Number((body as any)?.coffeeBreak?.durationMinutes);
    const coffeeBreakDurationMinutes = Number.isFinite(rawCoffeeBreakDurationMinutes)
      ? Math.max(
        TOURNAMENT_MIN_COFFEE_BREAK_MINUTES,
        Math.min(Math.floor(rawCoffeeBreakDurationMinutes), TOURNAMENT_MAX_COFFEE_BREAK_MINUTES)
      )
      : 5;

    if (!title) {
      set.status = 400;
      return { success: false, error: 'Tournament title is required' };
    }

    const creatorParticipant = authUser
      ? [{
        id: tournamentParticipantId(),
        userId: new mongoose.Types.ObjectId(authUser.userId),
        nickname: authUser.userName,
        avatar: authUser.avatar,
        active: true,
        removed: false,
        connected: true,
        joinedAt: new Date()
      }]
      : [];

    const tournament = new Tournament({
      title,
      roundsCount,
      timeControl: {
        timeMinutes,
        incrementSeconds
      },
      roundDelaySeconds,
      coffeeBreak: {
        enabled: coffeeBreakEnabled,
        afterRound: coffeeBreakAfterRound,
        durationMinutes: coffeeBreakDurationMinutes
      },
      creatorUserId: authUser ? new mongoose.Types.ObjectId(authUser.userId) : undefined,
      participants: creatorParticipant,
      rounds: [],
      status: 'setup',
      currentRoundNumber: 0,
      finishAfterCurrentRound: false
    });
    await tournament.save();

    const tournamentId = (tournament._id as mongoose.Types.ObjectId).toString();
    if (!authUser) {
      setTournamentAdminCookie(set, requestHeaders, tournamentId);
    }

    return { success: true, tournament: { ...buildTournamentResponse(tournament), canManage: true } };
  } catch (error: any) {
    console.error('Create tournament error:', error);
    set.status = 500;
    return { success: false, error: error.message || 'Failed to create tournament' };
  }
});

app.get('/api/tournaments/:id', async ({ params, headers, set }) => {
  try {
    const tournament = await Tournament.findById(params.id);
    if (!tournament) {
      set.status = 404;
      return { success: false, error: 'Tournament not found' };
    }

    return {
      success: true,
      tournament: await buildTournamentResponseForRequest(tournament, headers as Record<string, string | undefined>)
    };
  } catch (error: any) {
    set.status = 500;
    return { success: false, error: error.message || 'Failed to get tournament' };
  }
});

app.post('/api/tournaments/:id/join', async ({ params, body, headers, set }) => {
  try {
    const requestHeaders = headers as Record<string, string | undefined>;
    const tournament = await Tournament.findById(params.id);
    if (!tournament) {
      set.status = 404;
      return { success: false, error: 'Tournament not found' };
    }

    if (tournament.status === 'finished') {
      set.status = 409;
      return { success: false, error: 'Tournament is already finished' };
    }

    const authUser = await getAuthenticatedUserFromHeaders(requestHeaders);
    const guestParticipantId = normalizeGuestId((body as any)?.participantId);
    const nickname = authUser?.userName || normalizeTournamentNickname((body as any)?.nickname);
    const avatar = authUser?.avatar || String((body as any)?.avatar ?? '0');

    if (!authUser && !nickname) {
      set.status = 400;
      return { success: false, error: 'Guest nickname is required' };
    }

    const existingParticipant = tournament.participants.find((participant: any) => {
      if (authUser && participant.userId) {
        return participant.userId.toString() === authUser.userId;
      }
      return !participant.userId && guestParticipantId && participant.id === guestParticipantId;
    });

    if (existingParticipant) {
      if (existingParticipant.removed) {
        set.status = 403;
        return { success: false, error: 'Participant was removed from this tournament' };
      }

      existingParticipant.active = true;
      existingParticipant.connected = true;
      existingParticipant.leftAt = undefined;
      existingParticipant.nickname = nickname || existingParticipant.nickname;
      existingParticipant.avatar = avatar || existingParticipant.avatar;
      await tournament.save();
      broadcastTournament(tournament);
      return {
        success: true,
        participant: {
          id: existingParticipant.id,
          nickname: existingParticipant.nickname,
          avatar: existingParticipant.avatar
        },
        tournament: await buildTournamentResponseForRequest(tournament, requestHeaders)
      };
    }

    const currentPlayerCount = tournament.participants.filter((participant: any) => !participant.removed).length;
    if (currentPlayerCount >= TOURNAMENT_MAX_PLAYERS) {
      set.status = 409;
      return {
        success: false,
        error: `Tournament player limit is ${TOURNAMENT_MAX_PLAYERS}`
      };
    }

    const normalizedExistingNames = new Set(
      tournament.participants.map((participant: any) => participant.nickname.toLowerCase())
    );
    let uniqueNickname = nickname || 'Guest';
    let suffix = 2;
    while (normalizedExistingNames.has(uniqueNickname.toLowerCase())) {
      uniqueNickname = `${nickname} ${suffix}`;
      suffix++;
    }

    const participant = {
      id: guestParticipantId || tournamentParticipantId(),
      userId: authUser ? new mongoose.Types.ObjectId(authUser.userId) : undefined,
      nickname: uniqueNickname,
      avatar,
      active: true,
      removed: false,
      connected: true,
      joinedAt: new Date()
    };
    tournament.participants.push(participant);
    await tournament.save();
    broadcastTournament(tournament);

    return {
      success: true,
      participant: {
        id: participant.id,
        nickname: participant.nickname,
        avatar: participant.avatar
      },
      tournament: await buildTournamentResponseForRequest(tournament, requestHeaders)
    };
  } catch (error: any) {
    console.error('Join tournament error:', error);
    set.status = 500;
    return { success: false, error: error.message || 'Failed to join tournament' };
  }
});

app.post('/api/tournaments/:id/leave', async ({ params, body, headers, set }) => {
  try {
    const requestHeaders = headers as Record<string, string | undefined>;
    const tournament = await Tournament.findById(params.id);
    if (!tournament) {
      set.status = 404;
      return { success: false, error: 'Tournament not found' };
    }

    const authUser = await getAuthenticatedUserFromHeaders(requestHeaders);
    const participantId = normalizeGuestId((body as any)?.participantId);
    const participant = tournament.participants.find((item: any) =>
      (authUser && item.userId?.toString() === authUser.userId) || (participantId && item.id === participantId)
    );

    if (!participant) {
      set.status = 404;
      return { success: false, error: 'Participant not found' };
    }

    participant.active = false;
    participant.connected = false;
    participant.leftAt = new Date();
    await completeTournamentMatchesForAbsentParticipant(tournament, participant.id);
    await tournament.save();
    broadcastTournament(tournament);
    return { success: true, tournament: await buildTournamentResponseForRequest(tournament, requestHeaders) };
  } catch (error: any) {
    set.status = 500;
    return { success: false, error: error.message || 'Failed to leave tournament' };
  }
});

app.post('/api/tournaments/:id/remove-player', async ({ params, body, headers, set }) => {
  try {
    const requestHeaders = headers as Record<string, string | undefined>;
    const tournament = await Tournament.findById(params.id);
    const isManager = await canManageTournament(tournament, requestHeaders);
    if (!tournament || !isManager) {
      set.status = !tournament ? 404 : 403;
      return { success: false, error: !tournament ? 'Tournament not found' : 'Only creator can remove players' };
    }

    const participantId = String((body as any)?.participantId || '');
    const participant = tournament.participants.find((item: any) => item.id === participantId);
    if (!participant) {
      set.status = 404;
      return { success: false, error: 'Participant not found' };
    }

    participant.active = false;
    participant.removed = true;
    participant.connected = false;
    participant.leftAt = new Date();
    await completeTournamentMatchesForAbsentParticipant(tournament, participant.id);
    await tournament.save();
    broadcastTournament(tournament);
    return { success: true, tournament: await buildTournamentResponseForRequest(tournament, requestHeaders) };
  } catch (error: any) {
    set.status = 500;
    return { success: false, error: error.message || 'Failed to remove player' };
  }
});

app.post('/api/tournaments/:id/start', async ({ params, body, headers, set }) => {
  try {
    const requestHeaders = headers as Record<string, string | undefined>;
    const tournament = await Tournament.findById(params.id);
    const isManager = await canManageTournament(tournament, requestHeaders);
    if (!tournament || !isManager) {
      set.status = !tournament ? 404 : 403;
      return { success: false, error: !tournament ? 'Tournament not found' : 'Only creator can start tournament' };
    }

    if (tournament.status === 'finished') {
      set.status = 409;
      return { success: false, error: 'Tournament is already finished' };
    }

    const delaySecondsRaw = Number((body as any)?.delaySeconds || 0);
    const delaySeconds = [0, 60, 300].includes(delaySecondsRaw) ? delaySecondsRaw : 0;
    const tournamentId = (tournament._id as mongoose.Types.ObjectId).toString();

    clearTournamentStartTimer(tournamentId);

    if (delaySeconds > 0) {
      await scheduleTournamentRoundStart(tournament, delaySeconds);
      return { success: true, tournament: await buildTournamentResponseForRequest(tournament, requestHeaders) };
    }

    await startTournamentRound(tournament);
    return { success: true, tournament: await buildTournamentResponseForRequest(tournament, requestHeaders) };
  } catch (error: any) {
    console.error('Start tournament error:', error);
    set.status = 500;
    return { success: false, error: error.message || 'Failed to start tournament' };
  }
});

app.post('/api/tournaments/:id/finish-after-round', async ({ params, headers, set }) => {
  try {
    const requestHeaders = headers as Record<string, string | undefined>;
    const tournament = await Tournament.findById(params.id);
    const isManager = await canManageTournament(tournament, requestHeaders);
    if (!tournament || !isManager) {
      set.status = !tournament ? 404 : 403;
      return { success: false, error: !tournament ? 'Tournament not found' : 'Only creator can finish tournament' };
    }

    if (tournament.status === 'running') {
      tournament.finishAfterCurrentRound = true;
      const activeRound = getActiveTournamentRound(tournament);
      if (!activeRound) {
        finishTournament(tournament);
      }
      await tournament.save();
      broadcastTournament(tournament);
    }

    return { success: true, tournament: await buildTournamentResponseForRequest(tournament, requestHeaders) };
  } catch (error: any) {
    set.status = 500;
    return { success: false, error: error.message || 'Failed to mark final round' };
  }
});

app.post('/api/tournaments/:id/force-next-round', async ({ params, headers, set }) => {
  try {
    const requestHeaders = headers as Record<string, string | undefined>;
    const tournament = await Tournament.findById(params.id);
    const isManager = await canManageTournament(tournament, requestHeaders);
    if (!tournament || !isManager) {
      set.status = !tournament ? 404 : 403;
      return { success: false, error: !tournament ? 'Tournament not found' : 'Only creator can start next round' };
    }

    if (!shouldWaitBeforeNextTournamentRound(tournament)) {
      return { success: true, tournament: await buildTournamentResponseForRequest(tournament, requestHeaders) };
    }

    await scheduleTournamentRoundStart(tournament, getNextTournamentRoundDelaySeconds(tournament));
    return { success: true, tournament: await buildTournamentResponseForRequest(tournament, requestHeaders) };
  } catch (error: any) {
    set.status = 500;
    return { success: false, error: error.message || 'Failed to schedule next round' };
  }
});

app.post('/api/tournaments/:id/end-coffee-break', async ({ params, headers, set }) => {
  try {
    const requestHeaders = headers as Record<string, string | undefined>;
    const tournament = await Tournament.findById(params.id);
    const isManager = await canManageTournament(tournament, requestHeaders);
    if (!tournament || !isManager) {
      set.status = !tournament ? 404 : 403;
      return { success: false, error: !tournament ? 'Tournament not found' : 'Only creator can end coffee break' };
    }

    if (tournament.status !== 'scheduled' || tournament.nextRoundDelayKind !== 'coffeeBreak') {
      set.status = 409;
      return { success: false, error: 'Coffee break is not active' };
    }

    await scheduleTournamentRoundStart(tournament, getTournamentRoundDelaySeconds(tournament), 'regular');
    return { success: true, tournament: await buildTournamentResponseForRequest(tournament, requestHeaders) };
  } catch (error: any) {
    set.status = 500;
    return { success: false, error: error.message || 'Failed to end coffee break' };
  }
});

app.post('/api/tournaments/:id/add-round', async ({ params, headers, set }) => {
  try {
    const requestHeaders = headers as Record<string, string | undefined>;
    const tournament = await Tournament.findById(params.id);
    const isManager = await canManageTournament(tournament, requestHeaders);
    if (!tournament || !isManager) {
      set.status = !tournament ? 404 : 403;
      return { success: false, error: !tournament ? 'Tournament not found' : 'Only creator can add rounds' };
    }

    if (tournament.status === 'finished') {
      set.status = 409;
      return { success: false, error: 'Tournament is already finished' };
    }

    if (tournament.roundsCount >= TOURNAMENT_MAX_ROUNDS) {
      set.status = 409;
      return { success: false, error: `Tournament round limit is ${TOURNAMENT_MAX_ROUNDS}` };
    }

    tournament.roundsCount += 1;
    await tournament.save();
    broadcastTournament(tournament);
    return { success: true, tournament: await buildTournamentResponseForRequest(tournament, requestHeaders) };
  } catch (error: any) {
    set.status = 500;
    return { success: false, error: error.message || 'Failed to add round' };
  }
});

app.post('/api/tournaments/:id/create-tie-break', async ({ params, headers, set }) => {
  try {
    const requestHeaders = headers as Record<string, string | undefined>;
    const tournament = await Tournament.findById(params.id);
    const isManager = await canManageTournament(tournament, requestHeaders);
    if (!tournament || !isManager) {
      set.status = !tournament ? 404 : 403;
      return { success: false, error: !tournament ? 'Tournament not found' : 'Only creator can create tie-break' };
    }

    const created = await createPrizeTieBreakRound(tournament);
    if (!created) {
      set.status = 409;
      return { success: false, error: 'Tie-break is not available' };
    }

    return { success: true, tournament: await buildTournamentResponseForRequest(tournament, requestHeaders) };
  } catch (error: any) {
    set.status = 500;
    return { success: false, error: error.message || 'Failed to create tie-break' };
  }
});

app.post('/api/tournaments/:id/decline-tie-break', async ({ params, headers, set }) => {
  try {
    const requestHeaders = headers as Record<string, string | undefined>;
    const tournament = await Tournament.findById(params.id);
    const isManager = await canManageTournament(tournament, requestHeaders);
    if (!tournament || !isManager) {
      set.status = !tournament ? 404 : 403;
      return { success: false, error: !tournament ? 'Tournament not found' : 'Only creator can decline tie-break' };
    }

    tournament.tieBreakDeclined = true;
    await tournament.save();
    broadcastTournament(tournament);
    return { success: true, tournament: await buildTournamentResponseForRequest(tournament, requestHeaders) };
  } catch (error: any) {
    set.status = 500;
    return { success: false, error: error.message || 'Failed to decline tie-break' };
  }
});

const homeInvitation = registerFriends(app, getAuthenticatedUserFromHeaders, {
  create: ({ minutes, increment, hints, fen }) => createRoomWithConfig({
    whiteTimer: minutes * 60, blackTimer: minutes * 60, increment, withAIhints: hints, currentFEN: fen,
  }).roomId,
  waiting(target, sender) {
    const room = rooms.get(target);
    if (!room || room.botSettings || room.tournament || room.rematchSeats ||
        room.users.size !== 1 || room.gameState.gameStarted || room.gameState.gameEnded) return;
    const player = Array.from(room.users.values())[0];
    const timer = room.gameState.timer;
    if (player?.registeredUserId?.toString() !== sender || !player.isConnected ||
        player.ws.raw.readyState !== WebSocket.OPEN || !timer) return;
    return (timer.initialWhiteTime / 60) + ' + ' + (timer.whiteIncrement ?? 0);
  },
  live: target => {
    const room = rooms.get(target);
    return !!room && isLiveGame(room);
  },
  connectedPlayers() {
    const connected = new Set<string>();
    for (const room of rooms.values()) {
      if (room.gameState.gameEnded) continue;
      for (const player of room.users.values()) {
        if (player.isConnected && player.registeredUserId) connected.add(player.registeredUserId.toString());
      }
    }
    return connected;
  },
});

app.get('/api/random-match/status', async ({ query, headers, set }) => {
  try {
    const timeControl = getRandomMatchTimeConfig(
      (query as any)?.timeMinutes,
      (query as any)?.incrementSeconds
    );

    const participantId = await getRandomMatchParticipant(
      headers as Record<string, string | undefined>,
      (query as any)?.guestId
    );
    set.headers['Cache-Control'] = 'private, no-store';
    const result = randomMatchQueue.status(timeControl, participantId ?? undefined, normalizeGuestId(query.connectionId) ?? undefined);
    if (query.home === '1' && participantId?.startsWith('user:') && result.status === 'idle') {
      return { ...result, invitation: homeInvitation(participantId.slice(5)) };
    }
    return result;
  } catch (error: any) {
    console.error('Random match status error:', error);
    set.status = 500;
    return {
      success: false,
      error: error.message || 'Failed to fetch random match status'
    };
  }
});

app.delete('/api/random-match/leave', async ({ headers, query, set }) => {
  try {
    const participantId = await getRandomMatchParticipant(
      headers as Record<string, string | undefined>,
      (query as any)?.guestId
    );

    if (participantId) {
      randomMatchQueue.leave(participantId, normalizeGuestId(query.connectionId) ?? undefined);
    }

    return {
      success: true,
      status: 'left',
      totalPlayersInRandomQueue: randomMatchQueue.size
    };
  } catch (error: any) {
    console.error('Random match leave error:', error);
    set.status = 500;
    return {
      success: false,
      error: error.message || 'Failed to leave random match queue'
    };
  }
});

// Create room endpoint
function createRoomResponse(timerConfig: any) {
  const { roomId, room, timerConfig: normalizedConfig } = createRoomWithConfig(timerConfig);
  return {
    success: true,
    roomId,
    message: 'Room created successfully',
    gameMode: room.gameMode,
    vsBot: room.botSettings?.enabled ?? false,
    withAIhints: room.gameState.withAIhints,
    botDifficulty: room.botSettings?.difficulty,
    botMoveTimeMs: room.botSettings?.moveTimeMs,
    timerConfig: {
      whiteTimer: normalizedConfig.whiteTimer,
      blackTimer: normalizedConfig.blackTimer,
      increment: normalizedConfig.increment,
    }
  };
}

app.post('/api/rooms', async ({ body, set }) => {
  // Извлекаем конфигурацию таймеров или используем значения по умолчанию
  // В Elysia body может быть строкой или объектом, поэтому парсим если нужно
  let timerConfig: any = {};
  if (typeof body === 'string') {
    try {
      timerConfig = JSON.parse(body);
    } catch (e) {
      timerConfig = {};
    }
  } else if (body && typeof body === 'object') {
    timerConfig = body;
  }

  // {"whiteTimer":60,"blackTimer":60,"increment":5,"currentFEN":"...","color":"white"}
  console.log('TIMER CONFIG BODY', body);
  console.log('TIMER CONFIG', timerConfig);

  const signature = JSON.stringify([
    timerConfig.whiteTimer, timerConfig.blackTimer, timerConfig.increment,
    timerConfig.vsBot, timerConfig.withAIhints, timerConfig.botDifficulty,
    timerConfig.botMoveTimeMs, timerConfig.color, timerConfig.currentFEN, timerConfig.gameMode,
  ]);
  try {
    return roomCreationRequests.run(timerConfig.requestId, signature, () => createRoomResponse(timerConfig));
  } catch (error) {
    if (!(error instanceof RoomCreationRequestError)) throw error;
    set.status = error.status;
    return { success: false, error: error.message };
  }
});

// Get room state endpoint
app.get('/api/rooms/:roomId', async ({ params }) => {
  const { roomId } = params;
  const room = rooms.get(roomId);
  
  if (!room) {
    return {
      success: false,
      error: 'Room not found'
    };
  }
  
  updateRoomActivity(roomId);
  
  return {
    gameState: room.gameState
  };
});

registerTimedPuzzles(app, getAuthenticatedUserFromHeaders);

app.get('/api/puzzles', async ({ query }) => {
  try {
    const pageParam = typeof query === 'object' && query !== null && 'page' in query ? query.page : undefined;
    const limitParam = typeof query === 'object' && query !== null && 'limit' in query ? query.limit : undefined;
    const statusParam = typeof query === 'object' && query !== null && 'status' in query ? query.status : undefined;
    const page = parseInt(String(pageParam || '1')) || 1;
    const limit = Math.min(parseInt(String(limitParam || '30')) || 30, 100);
    const skip = (page - 1) * limit;
    const filter: Record<string, unknown> = {
      isBlocked: { $ne: true },
    };

    if (statusParam) {
      const statuses = String(statusParam)
        .split(',')
        .map((status) => status.trim())
        .filter((status) => ['draft', 'published', 'rejected'].includes(status));

      if (statuses.length === 1) {
        filter.status = statuses[0];
      } else if (statuses.length > 1) {
        filter.status = { $in: statuses };
      }
    }

    const puzzles = await Puzzle.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .select('sourceGameId sourcePly initialFEN sideToMove solution difficulty themes status likesCount dislikesCount engineMeta createdAt')
      .lean();

    const total = await Puzzle.countDocuments(filter);

    return {
      success: true,
      puzzles: puzzles.map((puzzle) => ({
        id: (puzzle._id as mongoose.Types.ObjectId).toString(),
        sourceGameId: puzzle.sourceGameId,
        sourcePly: puzzle.sourcePly,
        initialFEN: puzzle.initialFEN,
        sideToMove: puzzle.sideToMove,
        solutionLength: Array.isArray(puzzle.solution) ? puzzle.solution.length : 0,
        difficulty: puzzle.difficulty,
        themes: puzzle.themes,
        status: puzzle.status,
        likesCount: puzzle.likesCount || 0,
        dislikesCount: puzzle.dislikesCount || 0,
        engineMeta: puzzle.engineMeta,
        createdAt: puzzle.createdAt,
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  } catch (error: any) {
    console.error('Get puzzles error:', error);
    return {
      success: false,
      error: error.message || 'Failed to get puzzles',
    };
  }
}, {
  query: t.Object({
    page: t.Optional(t.String()),
    limit: t.Optional(t.String()),
    status: t.Optional(t.String()),
  })
});

app.get('/api/puzzles/random', async ({ query, set }) => {
  try {
    const statusParam = typeof query === 'object' && query !== null && 'status' in query ? query.status : undefined;
    const excludeParam = typeof query === 'object' && query !== null && 'exclude' in query ? query.exclude : undefined;
    const filter: any = {
      isBlocked: { $ne: true },
    };

    if (statusParam) {
      const statuses = String(statusParam)
        .split(',')
        .map((status) => status.trim())
        .filter((status) => ['draft', 'published', 'rejected'].includes(status));

      if (statuses.length === 1) {
        filter.status = statuses[0];
      } else if (statuses.length > 1) {
        filter.status = { $in: statuses };
      }
    }

    if (excludeParam) {
      const excludedIds = String(excludeParam)
        .split(',')
        .map((id) => id.trim())
        .filter((id) => mongoose.Types.ObjectId.isValid(id))
        .map((id) => new mongoose.Types.ObjectId(id));

      if (excludedIds.length === 1) {
        filter._id = { $ne: excludedIds[0] };
      } else if (excludedIds.length > 1) {
        filter._id = { $nin: excludedIds };
      }
    }

    const [puzzle] = await Puzzle.aggregate([
      { $match: filter },
      { $sample: { size: 1 } },
    ]);

    if (!puzzle) {
      set.status = 404;
      return {
        success: false,
        error: 'Puzzle not found',
      };
    }

    return {
      success: true,
      puzzle: {
        id: puzzle._id.toString(),
        sourceGameId: puzzle.sourceGameId,
        sourcePly: puzzle.sourcePly,
        initialFEN: puzzle.initialFEN,
        sideToMove: puzzle.sideToMove,
        solution: puzzle.solution,
        difficulty: puzzle.difficulty,
        themes: puzzle.themes,
        status: puzzle.status,
        likesCount: puzzle.likesCount || 0,
        dislikesCount: puzzle.dislikesCount || 0,
        engineMeta: puzzle.engineMeta,
        createdAt: puzzle.createdAt,
      },
    };
  } catch (error: any) {
    console.error('Get random puzzle error:', error);
    return {
      success: false,
      error: error.message || 'Failed to get random puzzle',
    };
  }
}, {
  query: t.Object({
    status: t.Optional(t.String()),
    exclude: t.Optional(t.String()),
  })
});

app.get('/api/puzzles/:id', async ({ params, set }) => {
  try {
    const { id } = params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      set.status = 400;
      return {
        success: false,
        error: 'Invalid puzzle ID',
      };
    }

    const puzzle = await Puzzle.findById(id).lean();
    if (!puzzle || puzzle.isBlocked) {
      set.status = 404;
      return {
        success: false,
        error: 'Puzzle not found',
      };
    }

    return {
      success: true,
      puzzle: {
        id: (puzzle._id as mongoose.Types.ObjectId).toString(),
        sourceGameId: puzzle.sourceGameId,
        sourcePly: puzzle.sourcePly,
        initialFEN: puzzle.initialFEN,
        sideToMove: puzzle.sideToMove,
        solution: puzzle.solution,
        difficulty: puzzle.difficulty,
        themes: puzzle.themes,
        status: puzzle.status,
        likesCount: puzzle.likesCount || 0,
        dislikesCount: puzzle.dislikesCount || 0,
        engineMeta: puzzle.engineMeta,
        createdAt: puzzle.createdAt,
      },
    };
  } catch (error: any) {
    console.error('Get puzzle error:', error);
    return {
      success: false,
      error: error.message || 'Failed to get puzzle',
    };
  }
});

app.post('/api/puzzles/:id/complete', async ({ params, body, headers, set }) => {
  const { id } = params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    set.status = 400;
    return { success: false, error: 'Invalid puzzle ID' };
  }
  if (!/^[a-f0-9]{32}$/.test(body.attemptId)) {
    set.status = 400;
    return { success: false, error: 'Invalid attempt ID' };
  }

  try {
    const solvedAt = new Date();
    const puzzle = await Puzzle.findOne({ _id: id, isBlocked: { $ne: true } }).select('solution difficulty').lean();
    if (!puzzle) {
      set.status = 404;
      return { success: false, error: 'Puzzle not found' };
    }

    const playerMoves = puzzle.solution.filter((_, index) => index % 2 === 0);
    const matchesSolution = playerMoves.length > 0 && playerMoves.length === body.moves.length
      && playerMoves.every(({ from, to }, index) => {
        const [fromX, fromY, toX, toY] = body.moves[index]!;
        return fromX === from[0] && fromY === from[1] && toX === to[0] && toY === to[1];
      });
    if (!matchesSolution) {
      set.status = 400;
      return { success: false, error: 'Moves do not match the puzzle solution' };
    }

    const user = await getAuthenticatedUserFromHeaders(headers);
    const personal = user && typeof body.clean === 'boolean'
      ? { userId: user.userId, clean: body.clean, difficulty: puzzle.difficulty }
      : {};
    await PuzzleCompletion.updateOne(
      { _id: body.attemptId },
      { $setOnInsert: { puzzleId: puzzle._id, solvedAt, ...personal } },
      { upsert: true }
    );
    return { success: true, personal: 'userId' in personal };
  } catch (error) {
    console.error('Record puzzle completion error:', error);
    set.status = 500;
    return { success: false, error: 'Failed to record puzzle completion' };
  }
}, {
  body: t.Object({
    attemptId: t.String(),
    clean: t.Optional(t.Boolean()),
    moves: t.Array(t.Tuple([t.Integer(), t.Integer(), t.Integer(), t.Integer()]), { minItems: 1 }),
  }),
});

app.post('/api/puzzles/:id/rate', async ({ params, body, set }) => {
  try {
    const { id } = params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      set.status = 400;
      return {
        success: false,
        error: 'Invalid puzzle ID',
      };
    }

    const rating = (body as any)?.rating;
    if (rating !== 'like' && rating !== 'dislike') {
      set.status = 400;
      return {
        success: false,
        error: 'Invalid rating',
      };
    }

    const puzzle = await Puzzle.findOneAndUpdate(
      { _id: id, isBlocked: { $ne: true } },
      rating === 'like' ? { $inc: { likesCount: 1 } } : { $inc: { dislikesCount: 1 } },
      { new: true },
    ).lean();

    if (!puzzle) {
      set.status = 404;
      return {
        success: false,
        error: 'Puzzle not found',
      };
    }

    return {
      success: true,
      likesCount: puzzle.likesCount || 0,
      dislikesCount: puzzle.dislikesCount || 0,
    };
  } catch (error: any) {
    console.error('Rate puzzle error:', error);
    return {
      success: false,
      error: error.message || 'Failed to rate puzzle',
    };
  }
}, {
  body: t.Object({
    rating: t.Union([t.Literal('like'), t.Literal('dislike')]),
  })
});

app.post('/api/puzzles/:id/report-invalid', async ({ params, body, set }) => {
  try {
    const { id } = params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      set.status = 400;
      return {
        success: false,
        error: 'Invalid puzzle ID',
      };
    }

    const reason = String((body as any)?.reason || 'Client validation failed').trim().slice(0, 500);
    const puzzle = await Puzzle.findByIdAndUpdate(
      id,
      {
        $set: {
          isBlocked: true,
          blockedAt: new Date(),
          blockedReason: reason || 'Client validation failed',
        },
      },
      { new: true },
    ).lean();

    if (!puzzle) {
      set.status = 404;
      return {
        success: false,
        error: 'Puzzle not found',
      };
    }

    return {
      success: true,
      isBlocked: Boolean(puzzle.isBlocked),
      blockedReason: puzzle.blockedReason || null,
    };
  } catch (error: any) {
    console.error('Report invalid puzzle error:', error);
    set.status = 500;
    return {
      success: false,
      error: error.message || 'Failed to report invalid puzzle',
    };
  }
}, {
  body: t.Object({
    reason: t.Optional(t.String()),
  })
});

// Game analysis endpoint. Starts analysis only when the analysis page asks for it.
app.get('/api/analysis/:gameId', async ({ params, headers }) => {
  try {
    const { gameId } = params;
    const game = await Game.findOne({ roomId: gameId }).select('excludedFromAnalysis gameMode').lean();
    if (game?.excludedFromAnalysis || game?.gameMode === "twoQueens") {
      return {
        success: false,
        error: 'Analysis is disabled for this game mode',
      };
    }

    const analysis = await gameAnalysisService.getOrStart(gameId);
    const viewerKey = getAnalysisViewerKey(headers);

    if (viewerKey) {
      await GameAnalysis.updateOne(
        { gameId },
        { $addToSet: { uniqueViewerKeys: viewerKey } }
      );
    }

    return {
      success: true,
      status: analysis?.status || 'running',
      progress: {
        stage: analysis?.progressStage,
        current: analysis?.progressCurrent || 0,
        total: analysis?.progressTotal || 0,
      },
      analysis,
    };
  } catch (error: any) {
    console.error('[game-analysis] Get analysis error:', error);
    return {
      success: false,
      error: error.message || 'Failed to get game analysis',
    };
  }
});

app.post('/api/analysis/:gameId/retry', async ({ params }) => {
  try {
    const { gameId } = params;
    const game = await Game.findOne({ roomId: gameId }).select('excludedFromAnalysis gameMode').lean();
    if (game?.excludedFromAnalysis || game?.gameMode === "twoQueens") {
      return {
        success: false,
        error: 'Analysis is disabled for this game mode',
      };
    }

    const analysis = await gameAnalysisService.retry(gameId);

    return {
      success: true,
      status: analysis?.status || 'running',
      progress: {
        stage: analysis?.progressStage,
        current: analysis?.progressCurrent || 0,
        total: analysis?.progressTotal || 0,
      },
      analysis,
    };
  } catch (error: any) {
    console.error('[game-analysis] Retry analysis error:', error);
    return {
      success: false,
      error: error.message || 'Failed to retry game analysis',
    };
  }
});

app.get('/api/analysis/:gameId/events', ({ params }) => {
  const { gameId } = params;
  const encoder = new TextEncoder();
  let unsubscribe: (() => void) | null = null;
  let heartbeat: ReturnType<typeof setInterval>;

  const cleanup = () => {
    clearInterval(heartbeat);
    unsubscribe?.();
    unsubscribe = null;
  };

  const stream = new ReadableStream({
    start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };

      // Analyses run in sequence. Keep queued clients connected between progress events.
      heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(': keep-alive\n\n'));
        } catch {
          cleanup();
        }
      }, 5000);
      unsubscribe = gameAnalysisService.subscribe(gameId, {
        send,
        close: () => {
          cleanup();
          try {
            controller.close();
          } catch {
            // The browser may have closed the stream first.
          }
        },
      });

      send('connected', { gameId });
    },
    cancel: cleanup,
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
      Connection: 'keep-alive',
    },
  });
});

app.ws('/ws/tournament', {
  query: t.Object({
    tournamentId: t.String(),
    participantId: t.Optional(t.String())
  }),
  body: t.Any(),

  async open(ws) {
    const { tournamentId, participantId } = ws.data.query;
    const tournament = await Tournament.findById(tournamentId);
    if (!tournament) {
      ws.send({ type: 'error', error: 'Tournament not found' });
      ws.close();
      return;
    }

    if (!tournamentClients.has(tournamentId)) {
      tournamentClients.set(tournamentId, new Map());
    }

    const clientKey = participantId || `viewer:${generateShortId()}:${Math.random().toString(36).slice(2)}`;
    tournamentClients.get(tournamentId)!.set(clientKey, ws);

    if (participantId) {
      const participant = tournament.participants.find((item: any) => item.id === participantId);
      if (participant && tournament.status !== 'finished') {
        participant.connected = true;
        participant.leftAt = undefined;
        const scheduledNextRound = await maybeScheduleNextTournamentRound(tournament);
        if (!scheduledNextRound) {
          await tournament.save();
          broadcastTournament(tournament);
        }
      } else {
        broadcastTournament(tournament);
      }
    }

    ws.send({
      type: 'tournamentState',
      tournament: buildTournamentResponse(tournament),
      time: Date.now()
    });
  },

  async message(ws, data: any) {
    if (data?.type === 'ping') {
      ws.send({ type: 'pong', time: Date.now() });
    }
  },

  async close(ws) {
    const { tournamentId, participantId } = ws.data.query;
    const clients = tournamentClients.get(tournamentId);
    if (!clients) {
      return;
    }

    if (participantId && clients.get(participantId) === ws) {
      clients.delete(participantId);
    } else {
      for (const [key, client] of clients) {
        if (client === ws) {
          clients.delete(key);
          break;
        }
      }
    }

    if (clients.size === 0) {
      tournamentClients.delete(tournamentId);
    }

    if (participantId) {
      const tournament = await Tournament.findById(tournamentId);
      const participant = tournament?.participants.find((item: any) => item.id === participantId);
      if (tournament && participant && tournament.status !== 'finished') {
        participant.connected = false;
        await tournament.save();
        broadcastTournament(tournament);
      }
    }
  }
});

// Watch links never create rooms, reclaim a seat or accept player commands.
app.ws('/ws/watch', {
  query: t.Object({ roomId: t.String() }),
  open(ws) {
    const room = rooms.get(ws.data.query.roomId);
    if (!room || !room.gameState.gameStarted || room.gameState.gameEnded) {
      ws.send({ type: "roomExpired" });
      ws.close();
      return;
    }
    joinSpectator(room, ws);
  },
  close(ws) {
    const room = rooms.get(ws.data.query.roomId);
    if (room) leaveSpectator(room, ws);
  },
});

app.ws('/ws/room', {
  query: t.Object({
      roomId: t.String(),
      userName: t.String(),
      avatar: t.String(),
      clientId: t.Optional(t.String()),
      wuid: t.Optional(t.String()),
      currentFEN: t.Optional(t.String()),
      color: t.Optional(t.Union([t.Literal("white"), t.Literal("black")])),
      authToken: t.Optional(t.String()), // Опциональный токен аутентификации
      hasMobilePlayer: t.Optional(t.String()) // Необязательный параметр для указания мобильного подключения (строка "true" или "1")
  }),

  body: t.Union([
    t.Object({
      type: t.Literal("cursor"),
      position: t.Union([
        t.Object({
          x: t.Number(),
          y: t.Number()
        }),
        t.Array(t.Object({
          x: t.Number(),
          y: t.Number()
        }))
      ]),
      screenSize: t.Object({
        width: t.Number(),
        height: t.Number()
      })
    }),
    t.Object({
      type: t.Literal("message"),
      message: t.String()
    }),
    t.Object({
      type: t.Literal("move"),
      moveData: t.Object({
        FEN: t.String(),
        from: t.Tuple([t.Number(), t.Number()]),
        to: t.Tuple([t.Number(), t.Number()]),
        figure: t.Object({
          color: t.Union([t.Literal("white"), t.Literal("black")]),
          type: t.Union([
            t.Literal("pawn"),
            t.Literal("bishop"),
            t.Literal("knight"),
            t.Literal("rook"),
            t.Literal("queen"),
            t.Literal("king")
          ])
        })
      })
    }),
    t.Object({
      type: t.Literal("gameResult"),
      gameResult: t.Object({
        resultType: t.Union([
          t.Literal("mat"),
          t.Literal("pat"),
          t.Literal("draw"),
          t.Literal("resignation")
        ]),
        winColor: t.Optional(t.Union([
          t.Literal("white"),
          t.Literal("black")
        ]))
      })
    }),
    t.Object({
      type: t.Literal("rematch"),
      action: t.Union([t.Literal("offer"), t.Literal("accept"), t.Literal("decline"), t.Literal("cancel")]),
      offerId: t.Optional(t.String({ maxLength: 64 })),
    }),
    t.Object({
      type: t.Literal("drawOffer"),
      action: t.Union([
        t.Literal("offer"),
        t.Literal("accept"),
        t.Literal("decline")
      ])
    }),
    t.Object({
      type: t.Literal("hintAI")
    }),
    t.Object({
      type: t.Literal("rollback"),
      steps: t.Number()
    }),
    t.Object({
      type: t.Literal("resign"),
      leave: t.Optional(t.Boolean())
    }),
    t.Object({
      type: t.Literal("absenceClaim"),
      since: t.Number(),
      outcome: t.Union([t.Literal("win"), t.Literal("draw")])
    }),
    t.Object({
      type: t.Literal("timerTick")
    })
  ]),

  async open(ws) {
      const { roomId, userName, avatar, clientId, wuid, currentFEN: queryFEN, color: queryColor, authToken, hasMobilePlayer: queryHasMobilePlayer } = ws.data.query;
      const normalizedUserName = userName?.trim() || "Anonymous cat";
      const playerWuid = normalizeGuestId(wuid) ?? undefined;

      // Преобразуем строку "true" или "1" в boolean для hasMobilePlayer
      const hasMobilePlayer: boolean = queryHasMobilePlayer === "true" || queryHasMobilePlayer === "1";

      // Получаем registeredUserId из токена синхронно перед сохранением пользователя
      let registeredUserId: mongoose.Types.ObjectId | undefined;
      if (authToken) {
        try {
          const payload = await verifyToken(authToken);
          if (payload && payload.userId) {
            registeredUserId = new mongoose.Types.ObjectId(payload.userId);
            console.log(`✅ User authenticated: ${userName}, userId: ${registeredUserId.toString()}`);
          }
        } catch (error) {
          // Игнорируем ошибки токена, пользователь может играть без регистрации
          console.log('Token verification failed, user will play without registration:', error);
        }
      } else {
        console.log(`ℹ️ User connecting without auth: ${userName}`);
      }

      let room = rooms.get(roomId);

      console.log('ROOM ID:', roomId);
      console.log('ROOM FOUND:', !!room);
      console.log('ROOM', room?.gameState);

      if (room && typeof room.gameState.withAIhints !== 'boolean') {
          room.gameState.withAIhints = room.botSettings?.enabled
            ? room.botSettings.allowAIhints !== false
            : false;
      }
      if (room?.botSettings?.enabled && room.botSettings.allowAIhints !== false && room.gameState.withAIhints !== true) {
          room.gameState.withAIhints = true;
      }

      if (!room) {
          console.log('ROOM NOT DEFINED - CREATING NEW ROOM WITH DEFAULT TIMERS');  

          // Если currentFEN не передан, пустой или null, используем INITIAL_FEN для обычной игры
          const currentFEN = (queryFEN && queryFEN.trim()) 
            ? queryFEN 
            : INITIAL_FEN;
          
          // Цвет для первого подключившегося игрока (необязательный)
          const firstPlayerColor = (queryColor === "white" || queryColor === "black") 
            ? queryColor 
            : undefined;
          
          // Определяем текущего игрока из FEN
          const currentPlayer = getCurrentPlayerFromFEN(currentFEN);

          room = {
            users: new Map(),
            spectators: new Map(),
            initialFEN: currentFEN,
            startedVia: 'friend',
            gameState: {
              gameType: undefined,
              tournamentId: undefined,
              currentFEN: currentFEN,
              moveHistory: [],
              currentPlayer: currentPlayer,
              currentColor: currentPlayer,
              withAIhints: false,
              gameStarted: false,
              gameEnded: false,
              gameResult: undefined,
              drawOffer: undefined,
              drawOfferCount: {},
              timer: {
                whiteTime: DEFAULT_TIME_SECONDS, // 10 минут по умолчанию
                blackTime: DEFAULT_TIME_SECONDS, // 10 минут по умолчанию
                whiteIncrement: 0, // без добавки времени
                blackIncrement: 0, // без добавки времени
                initialWhiteTime: DEFAULT_TIME_SECONDS, // 10 минут по умолчанию
                initialBlackTime: DEFAULT_TIME_SECONDS // 10 минут по умолчанию
              }
            },
            firstPlayerColor: firstPlayerColor,
            hasMobilePlayer: hasMobilePlayer ? true : undefined
          };
          rooms.set(roomId, room);
          updateRoomActivity(roomId);
          metrics.roomsCreated++;
      }

      const reservedSeat = room.rematchSeats?.find(seat => seat.registeredUserId
          ? seat.registeredUserId === registeredUserId?.toString()
          : !!clientId && seat.clientId === clientId);
      if (room.rematchSeats && !reservedSeat) {
          joinSpectator(room, ws);
          return;
      }

      // Проверяем, есть ли уже такой пользователь в комнате (clientId/registeredUserId),
      // а userName используем только как legacy fallback
      let existingUserId: string | null = null;
      for (const [userId, userData] of room.users) {
          const sameClientId = !!clientId && userData.clientId === clientId;
          const sameRegisteredUser = !!registeredUserId
            && !!userData.registeredUserId
            && userData.registeredUserId.toString() === registeredUserId.toString();
          const sameUserNameLegacy = !clientId && !registeredUserId && userData.userName === userName;

          if (reservedSeat ? userData.color === reservedSeat.color : sameClientId || sameRegisteredUser || sameUserNameLegacy) {
              existingUserId = userId;
              break;
          }
      }

      // Если пользователь с таким именем уже есть, заменяем его соединение
      if (existingUserId) {
          const existingUserData = room.users.get(existingUserId);
          if (existingUserData) {
              // Закрываем старое соединение
              existingUserData.ws.close();
          }
          
          // Обновляем данные пользователя с новым WebSocket
          // Сохраняем registeredUserId если он был установлен ранее или получаем новый
          // Приоритет: новый registeredUserId > существующий registeredUserId
          const currentRegisteredUserId = registeredUserId || existingUserData?.registeredUserId;
          room.users.set(existingUserId, {
              userName: existingUserData?.userName || normalizedUserName,
              avatar: avatar,
              clientId: clientId || existingUserData?.clientId,
              wuid: existingUserData?.wuid ?? playerWuid,
              ws: ws,
              isConnected: true,
              color: existingUserData?.color,
              cursorPosition: existingUserData?.cursorPosition,
              registeredUserId: currentRegisteredUserId,
              gameStartedAt: existingUserData?.gameStartedAt
          });

          // Устанавливаем hasMobilePlayer если пользователь переподключился с мобильного приложения
          if (hasMobilePlayer) {
              room.hasMobilePlayer = true;
          }

          updateRoomActivity(roomId);
          updateMetrics();

          // Приветствие для вернувшегося пользователя
          ws.send({ 
            system: true, 
            message: `Welcome back to room ${roomId}, ${existingUserData?.userName || normalizedUserName}! Your ID: ${existingUserId}`,
            type: "reconnection",
            gameState: getPersonalizedGameState(room, existingUserId),
            userColor: existingUserData?.color
          });
          if (existingUserData?.pendingDrawDecline && !room.gameState.gameEnded) {
            ws.send({ type: "drawDeclined" });
          }

          // Отправляем текущее состояние таймера если игра идет
          if (room.gameState.gameStarted && !room.gameState.gameEnded && room.gameState.timer) {
            ws.send({
              type: "timerTick",
              timer: room.gameState.timer,
              currentPlayer: room.gameState.currentPlayer,
              time: Date.now()
            });
            
            // Убеждаемся, что таймер комнаты работает
            if (!roomTimers.has(roomId)) {
              createRoomTimer(roomId);
            }
          }

          syncSpectators(room);
          syncRematch(room);
          // Уведомляем других пользователей о возвращении
          for (const [id, userData] of room.users) {
              if (id !== existingUserId && userData.isConnected) {
                  userData.ws.send({ type: "opponentReturned", system: true, message: `${existingUserData?.userName || normalizedUserName} rejoined the room` });
              }
          }

          if (room.botSettings?.enabled) {
            void triggerBotMoveIfNeeded(roomId);
          }
          return;
      }

      const maxRoomUsers = room.botSettings?.enabled ? 1 : 2;

      // Если игровые слоты заняты, подключаем нового посетителя наблюдателем.
      // Reconnect реального игрока обработан выше по clientId/registeredUserId/name.
      if (room.users.size >= maxRoomUsers) {
          joinSpectator(room, ws);
          return;
      }

      // Генерируем новый ID для нового пользователя
      const userId = generateShortId();

      // Назначаем цвет пользователю
      let assignedColor: "white" | "black";
      if (reservedSeat) {
        assignedColor = reservedSeat.color;
      } else if (room.users.size === 0) {
        // Если это первый пользователь, фиксируем цвет в комнате один раз,
        // чтобы при обновлении страницы (и повторном подключении) сторона не менялась.
        if (!room.firstPlayerColor) {
          if (room.botSettings?.enabled && room.botSettings.color) {
            room.firstPlayerColor = room.botSettings.color === "white" ? "black" : "white";
          } else {
            room.firstPlayerColor = assignRandomColor();
          }
        }
        assignedColor = room.firstPlayerColor;
        if (room.botSettings?.enabled) {
          room.botSettings.color = assignedColor === "white" ? "black" : "white";
        }
      } else {
        // Если уже есть пользователь, назначаем противоположный цвет
        const existingUserColor = room.users.get(Array.from(room.users.keys())[0] as string)?.color;
        assignedColor = existingUserColor === "white" ? "black" : "white";
      }

      // Сохраняем данные нового пользователя в комнате
      const finalUserName = buildUniqueUserNameInRoom(room, normalizedUserName);
      if (room.botSettings?.enabled && room.botSettings.name.toLowerCase() === finalUserName.toLowerCase()) {
        room.botSettings.name = generateGuestCatName(new Set([finalUserName]));
      }

      room.users.set(userId, {
          userName: finalUserName,
          avatar: avatar,
          clientId: clientId,
          wuid: playerWuid,
          ws: ws,
          isConnected: true,
          color: assignedColor,
          cursorPosition: { x: 0, y: 0 },
          registeredUserId: registeredUserId
      });
      
      if (registeredUserId) {
        console.log(`✅ User ${userName} connected with registeredUserId: ${registeredUserId.toString()}`);
      }

      // Устанавливаем hasMobilePlayer если пользователь подключился с мобильного приложения
      if (hasMobilePlayer) {
          room.hasMobilePlayer = true;
      }

      updateRoomActivity(roomId);
      updateMetrics();

      // приветствие для нового пользователя
      ws.send({
        system: true, 
        message: `Welcome to room ${roomId}, ${finalUserName}! Your ID: ${userId}`,
        type: "connection",
        userColor: assignedColor,
        gameState: getPersonalizedGameState(room, userId)
      });

      // Отправляем текущее состояние таймера если игра уже идет
      if (room.gameState.gameStarted && !room.gameState.gameEnded && room.gameState.timer) {
        ws.send({
          type: "timerTick",
          timer: room.gameState.timer,
          currentPlayer: room.gameState.currentPlayer,
          time: Date.now()
        });
      }

      // уведомляем других пользователей о подключении
      for (const [id, userData] of room.users) {
              if (id !== userId) {
                  userData.ws.send({ 
                      system: true, 
                      message: `${finalUserName} connected`,
                      opponentColor: assignedColor
                  });
              }
      }

      // Запускаем игру: в обычной комнате после 2 игроков, в bot-комнате после 1 игрока
      if (room.users.size === 2 || (room.botSettings?.enabled && room.users.size === 1)) {
          startRoomGame(room, roomId);

          if (room.botSettings?.enabled) {
            void triggerBotMoveIfNeeded(roomId);
          }
      }
  },

  async message(ws, data) {
      const { roomId } = ws.data.query;
      const room = rooms.get(roomId);
      if (!room) return;

      // Находим пользователя по WebSocket соединению
      let senderUserId: string | null = null;
      let senderUserData: UserData | null = null;
      // Elysia creates wrappers per event. Only the current seat's raw socket can act.
      for (const [userId, userData] of room.users) {
          if (userData.isConnected && userData.ws.raw === ws.raw) {
              senderUserId = userId;
              senderUserData = userData;
              break;
          }
      }

      if (!senderUserId || !senderUserData) return;

      // Rate limiting - проверяем лимит сообщений
      if (!checkRateLimit(senderUserId)) {
          ws.send({ 
              system: true, 
              message: "Too many messages. Please slow down.",
              type: "rateLimitExceeded"
          });
          return;
      }

      // Обновляем метрики и активность комнаты
      metrics.totalMessages++;
      messageCountInSecond++;
      updateRoomActivity(roomId);

      // Обрабатываем различные типы сообщений
      if (data.type === "rematch") {
          handleRematch(room, senderUserId, data.action, data.offerId);
      } else if (data.type === "message") {
          // Обычное текстовое сообщение
          for (const [id, userData] of room.users) {
              if (id === senderUserId || !userData.isConnected || !userData.ws) {
                  continue;
              }
              {
                  userData.ws.send({
                      type: "message",
                      from: senderUserData.userName,
                      userId: senderUserId,
                      message: data.message,
                      time: Date.now()
                  });
              }
          }
      } else if (data.type === "move") {
          // Шахматный ход
          if (!room.gameState.gameStarted) {
              ws.send({ system: true, message: "Game has not started yet" });
              return;
          }

          if (room.gameState.gameEnded) {
              ws.send({ system: true, message: "Game is already finished" });
              return;
          }

          // Проверяем, что ход делает правильный игрок
          if (senderUserData.color !== room.gameState.currentPlayer) {
              ws.send({ system: true, message: "Not your turn!" });
              return;
          }

          const previousFen = room.gameState.currentFEN;
          const moveDataFromClient = data.moveData as MoveData;
          let resolvedMoveData: MoveData = moveDataFromClient;

          // Для игры с ботом не доверяем FEN от клиента после хода:
          // пересчитываем его на сервере из предыдущей позиции + UCI хода.
          if (room.botSettings?.enabled) {
            try {
              const pendingMove = chessBot.getFenAfterRoomMove({
                fen: previousFen,
                moveData: moveDataFromClient,
              });
              pendingBotRoomMoves.set(roomId, pendingMove);
              try {
                const resolvedFen = await pendingMove;
                resolvedMoveData = { ...moveDataFromClient, FEN: resolvedFen };
              } finally {
                if (pendingBotRoomMoves.get(roomId) === pendingMove) pendingBotRoomMoves.delete(roomId);
              }
            } catch (error) {
              ws.send({ system: true, message: "Invalid move: server failed to resolve position" });
              return;
            }
          } else if (room.gameMode !== "twoQueens") {
            try {
              // Keep the board widget's wire coordinates, but derive rights and clocks on the server.
              resolvedMoveData = { ...moveDataFromClient, FEN: resolveRoomFen(previousFen, moveDataFromClient) };
            } catch {
              ws.send({
                type: "reconnection", system: true, message: "Invalid move",
                gameState: getRecipientGameState(room, senderUserId, false),
              });
              return;
            }
          }

          // Обновляем состояние игры
          room.gameState.currentFEN = resolvedMoveData.FEN;
          room.gameState.moveHistory.push(resolvedMoveData);
          
          // Добавляем время за ход (increment) если есть
          if (room.gameState.timer) {
            if (senderUserData.color === "white" && room.gameState.timer.whiteIncrement) {
              room.gameState.timer.whiteTime += room.gameState.timer.whiteIncrement;
            } else if (senderUserData.color === "black" && room.gameState.timer.blackIncrement) {
              room.gameState.timer.blackTime += room.gameState.timer.blackIncrement;
            }
          }
          
          // Определяем следующего игрока из FEN после хода.
          // Это безопаснее инверсии currentPlayer и предотвращает рассинхрон после промоции.
          const nextPlayerFromFen = getCurrentPlayerFromFEN(resolvedMoveData.FEN);
          if (nextPlayerFromFen === senderUserData.color) {
              ws.send({ system: true, message: "Invalid move state: turn did not change after move" });
              room.gameState.moveHistory.pop();
              room.gameState.currentFEN = room.gameState.moveHistory.length > 0
                ? room.gameState.moveHistory[room.gameState.moveHistory.length - 1]!.FEN
                : room.initialFEN;
              return;
          }

          room.gameState.currentPlayer = nextPlayerFromFen;
          // Обновляем currentColor синхронно с currentPlayer
          syncCurrentColor(room);

          // Для экспериментальных режимов не применяем обычные шахматные окончания.
          if (room.gameMode !== "twoQueens" && checkThreefoldRepetition(room)) {
              declareDrawByThreefoldRepetition(room, roomId);
              return; // Прерываем обработку, игра завершена
          }

          if (room.gameMode !== "twoQueens" && checkInsufficientMaterial(room)) {
              declareDrawByInsufficientMaterial(room, roomId);
              return; // Прерываем обработку, игра завершена
          }

          const twoQueensWinner = room.gameMode === "twoQueens"
            ? getTwoQueensEliminationWinner(room.gameState.currentFEN)
            : undefined;

          // Отправляем ход всем игрокам кроме отправителя
          for (const { id, userData, spectator } of getRoomRecipients(room)) {
              if ((!spectator && id === senderUserId) || !userData.isConnected || !userData.ws) {
                  continue;
              }
              {
                  userData.ws.send({
                      type: "move",
                      moveData: resolvedMoveData,
                      from: senderUserData.userName,
                      userId: senderUserId,
                      gameState: getRecipientGameState(room, id, spectator),
                      time: Date.now()
                  });
              }
          }

          if (twoQueensWinner) {
            declareTwoQueensElimination(room, roomId, twoQueensWinner);
            return;
          }

          if (room.botSettings?.enabled) {
            void triggerBotMoveIfNeeded(roomId);
          }
      } else if (data.type === "cursor") {
          // Позиция курсора
          // Нормализуем position если он пришел как массив
          let position = data.position;
          if (Array.isArray(position)) {
              position = position[0] || { x: 0, y: 0 };
          }
          
          senderUserData.cursorPosition = position;

          // Отправляем позицию курсора другим игрокам
          for (const [id, userData] of room.users) {
              if (id === senderUserId || !userData.isConnected || !userData.ws) {
                  continue;
              }
              {
                  userData.ws.send({
                      type: "cursor",
                      position: position,
                      screenSize: data.screenSize,
                      from: senderUserData.userName,
                      userId: senderUserId,
                      time: Date.now()
                  });
              }
          }
      } else if (data.type === "hintAI") {
          if (!room.gameState.gameStarted) {
              ws.send({ system: true, message: "Game has not started yet" });
              return;
          }

          if (room.gameState.gameEnded) {
              ws.send({ system: true, message: "Game is already finished" });
              return;
          }

          if (!room.gameState.withAIhints) {
              ws.send({ system: true, message: "AI hints are disabled for this room" });
              return;
          }

          const difficulty = room.botSettings?.difficulty ?? "medium";
          const moveTimeMs = room.botSettings?.moveTimeMs ?? 600;

          void (async () => {
              try {
                  const hint = await chessBot.getRoomMove({
                      fen: room.gameState.currentFEN,
                      difficulty,
                      moveTimeMs
                  });

                  if (!senderUserData?.isConnected || !senderUserData.ws) {
                      return;
                  }

                  senderUserData.ws.send({
                      type: "hintAI",
                      from: "Stockfish",
                      hint: {
                          from: hint.moveData.from,
                          to: hint.moveData.to
                      },
                      time: Date.now()
                  });
              } catch (error) {
                  ws.send({
                      system: true,
                      message: "Failed to get AI hint"
                  });
              }
          })();
      } else if (data.type === "rollback") {
          if (!room.gameState.gameStarted) {
              ws.send({ system: true, message: "Game has not started yet" });
              return;
          }

          if (room.gameState.gameEnded) {
              ws.send({ system: true, message: "Game is already finished" });
              return;
          }

          if (botMoveInProgressRooms.has(roomId)) {
              ws.send({ system: true, message: "Please wait for the current move calculation to finish" });
              return;
          }

          const steps = Number(data.steps);
          if (!Number.isInteger(steps) || steps <= 0) {
              ws.send({ system: true, message: "Invalid rollback steps. Use a positive integer" });
              return;
          }

          const maxSteps = room.gameState.moveHistory.length;
          if (steps > maxSteps) {
              ws.send({ system: true, message: `Invalid rollback steps. Use a number from 1 to ${maxSteps}` });
              return;
          }

          const rollbackMoveCount = room.gameState.moveHistory.length - steps;
          const { moveCount, lastMove } = rollbackRoomToMoveIndex(room, rollbackMoveCount);

          if (room.gameState.gameStarted && !room.gameState.gameEnded && room.gameState.timer && !roomTimers.has(roomId)) {
              createRoomTimer(roomId);
          }

          for (const { id, userData, spectator } of getRoomRecipients(room)) {
              if (userData.isConnected && userData.ws) {
                  userData.ws.send({
                      type: "move",
                      moveData: lastMove,
                      from: senderUserData.userName,
                      userId: senderUserId,
                      gameState: getRecipientGameState(room, id, spectator),
                      time: Date.now()
                  });
              }
          }

          for (const { userData } of getRoomRecipients(room)) {
              if (userData.isConnected && userData.ws) {
                  userData.ws.send({
                      system: true,
                      message: `${senderUserData.userName} rolled back ${steps} move(s). Current move index: ${moveCount}`
                  });
              }
          }

          if (room.botSettings?.enabled) {
              void triggerBotMoveIfNeeded(roomId);
          }
      } else if (data.type === "gameResult") {
          // A terminal result can arrive while Stockfish is still resolving the preceding move.
          const pendingMove = pendingBotRoomMoves.get(roomId);
          if (pendingMove) {
              try { await pendingMove; } catch { return; }
          }
          // Результат игры
          if (!room.gameState.gameStarted) {
              ws.send({ system: true, message: "Game has not started yet" });
              return;
          }

          if (room.gameState.gameEnded) {
              ws.send({ system: true, message: "Game is already finished" });
              return;
          }

          // Обновляем состояние игры
          room.gameState.gameEnded = true;
          room.gameState.gameResult = {
              resultType: data.gameResult.resultType,
              winColor: data.gameResult.winColor,
          };
          
    // Очищаем таймер комнаты
    clearRoomTimer(roomId);

          // Сохраняем игру в базу данных
          saveGameToDatabase(room, roomId);

          // Отправляем результат всем игрокам
          for (const { id, userData, spectator } of getRoomRecipients(room)) {
              if (userData.isConnected && userData.ws) {
                  userData.ws.send({
                      type: "gameResult",
                      gameResult: room.gameState.gameResult,
                      from: senderUserData.userName,
                      userId: senderUserId,
                      gameState: getRecipientGameState(room, id, spectator),
                      time: Date.now()
                  });
              }
          }

          // Отправляем системное сообщение о результате
          let resultMessage = "";
          if (data.gameResult.resultType === "mat") {
              resultMessage = `Checkmate! ${data.gameResult.winColor === "white" ? "White" : "Black"} wins!`;
          } else if (data.gameResult.resultType === "pat") {
              resultMessage = "Stalemate! Draw!";
          } else if (data.gameResult.resultType === "draw") {
              resultMessage = "Draw!";
          } else if (data.gameResult.resultType === "resignation") {
              resultMessage = `Resignation! ${data.gameResult.winColor === "white" ? "White" : "Black"} wins!`;
          }

          for (const { userData } of getRoomRecipients(room)) {
              if (userData.isConnected && userData.ws) {
                  userData.ws.send({
                      system: true,
                      message: resultMessage,
                      type: "gameEnd"
                  });
              }
          }
      } else if (data.type === "drawOffer") {
          // Предложение ничьей
          if (!room.gameState.gameStarted) {
              ws.send({ system: true, message: "Game has not started yet" });
              return;
          }

          if (room.gameState.gameEnded) {
              ws.send({ system: true, message: "Game is already finished" });
              return;
          }

          if (data.action === "offer") {
              // Предложение ничьей
              if (room.gameState.drawOffer && room.gameState.drawOffer.status === "pending") {
                  ws.send({ system: true, message: "There is already an active draw offer" });
                  return;
              }

              // В играх против бота бот всегда принимает ничью.
              if (room.botSettings?.enabled) {
                  room.gameState.drawOffer = {
                      from: senderUserId,
                      to: "bot",
                      status: "accepted"
                  };

                  room.gameState.gameEnded = true;
                  room.gameState.gameResult = {
                      resultType: "draw"
                  };

                  clearRoomTimer(roomId);
                  saveGameToDatabase(room, roomId);

                  for (const { id, userData, spectator } of getRoomRecipients(room)) {
                      if (userData.isConnected && userData.ws) {
                          userData.ws.send({
                              type: "gameResult",
                              gameResult: room.gameState.gameResult,
                              from: room.botSettings.name,
                              userId: senderUserId,
                              gameState: getRecipientGameState(room, id, spectator),
                              time: Date.now()
                          });
                      }
                  }

                  for (const { userData } of getRoomRecipients(room)) {
                      if (userData.isConnected && userData.ws) {
                          userData.ws.send({
                              system: true,
                              message: `${room.botSettings.name} accepted draw offer. Game ended in a draw.`,
                              type: "gameEnd"
                          });
                      }
                  }

                  return;
              }

              // Проверяем лимит предложений ничьей (максимум 2 на игрока)
              const offerCount = room.gameState.drawOfferCount[senderUserId] || 0;
              if (offerCount >= 2) {
                  ws.send({ system: true, message: "You have exhausted the draw offer limit" });
                  return;
              }

              // Находим оппонента
              let opponentUserId: string | null = null;
              let opponentUserName: string | null = null;
              for (const [id, userData] of room.users) {
                  if (id !== senderUserId) {
                      opponentUserId = id;
                      opponentUserName = userData.userName;
                      break;
                  }
              }

              if (!opponentUserId || !opponentUserName) {
                  ws.send({ system: true, message: "Opponent not found" });
                  return;
              }

              // Создаем предложение ничьей
              room.gameState.drawOffer = {
                  from: senderUserId,
                  to: opponentUserId,
                  status: "pending"
              };

              // Увеличиваем счетчик предложений
              room.gameState.drawOfferCount[senderUserId] = offerCount + 1;

              // Отправляем предложение оппоненту
              const opponent = room.users.get(opponentUserId);
              if (opponent?.isConnected) {
                  opponent.ws.send({
                      type: "drawOffer",
                      action: "offer",
                      from: senderUserData.userName,
                      userId: senderUserId,
                      gameState: getPersonalizedGameState(room, opponentUserId),
                      time: Date.now()
                  });
              }

              // Уведомляем отправителя
              ws.send({ 
                  system: true, 
                  message: `Draw offer sent to ${opponentUserName}` 
              });

          } else if (data.action === "accept") {
              // Принятие предложения ничьей
              if (!room.gameState.drawOffer || room.gameState.drawOffer.status !== "pending") {
                  ws.send({ system: true, message: "No active draw offer" });
                  return;
              }

              if (room.gameState.drawOffer.to !== senderUserId) {
                  ws.send({ system: true, message: "This offer is not for you" });
                  return;
              }

              // Обновляем статус предложения
              room.gameState.drawOffer.status = "accepted";

              // Завершаем игру ничьей
              room.gameState.gameEnded = true;
              room.gameState.gameResult = {
                  resultType: "draw"
              };
              
    // Очищаем таймер комнаты
    clearRoomTimer(roomId);

              // Сохраняем игру в базу данных
              saveGameToDatabase(room, roomId);

              // Отправляем результат всем игрокам
              for (const { id, userData, spectator } of getRoomRecipients(room)) {
                  if (userData.isConnected && userData.ws) {
                      userData.ws.send({
                          type: "gameResult",
                          gameResult: room.gameState.gameResult,
                          from: senderUserData.userName,
                          userId: senderUserId,
                          gameState: getRecipientGameState(room, id, spectator),
                          time: Date.now()
                      });
                  }
              }

              // Отправляем системное сообщение
              for (const { userData } of getRoomRecipients(room)) {
                  if (userData.isConnected && userData.ws) {
                      userData.ws.send({
                          system: true,
                          message: "Draw offer accepted! Game ended in a draw.",
                          type: "gameEnd"
                      });
                  }
              }

          } else if (data.action === "decline") {
              // Отклонение предложения ничьей
              if (!room.gameState.drawOffer || room.gameState.drawOffer.status !== "pending") {
                  ws.send({ system: true, message: "No active draw offer" });
                  return;
              }

              if (room.gameState.drawOffer.to !== senderUserId) {
                  ws.send({ system: true, message: "This offer is not for you" });
                  return;
              }

              // Обновляем статус предложения
              room.gameState.drawOffer.status = "declined";

              // Уведомляем отправителя предложения
              const offerSender = room.users.get(room.gameState.drawOffer.from);
              if (offerSender?.isConnected) {
                  offerSender.ws.send({
                      type: "drawDeclined",
                      system: true,
                      message: `${senderUserData.userName} declined the draw offer`
                  });
              } else if (offerSender) {
                  offerSender.pendingDrawDecline = true;
              }

              // Уведомляем отклоняющего
              ws.send({ 
                  system: true, 
                  message: "Draw offer declined" 
              });

              // Очищаем предложение
              room.gameState.drawOffer = undefined;
          }

      } else if (data.type === "resign" || data.type === "absenceClaim") {
          if (!room.gameState.gameStarted) {
              ws.send({ system: true, message: "Game has not started yet" });
              return;
          }

          if (room.gameState.gameEnded) {
              ws.send({ system: true, message: "Game is already finished" });
              return;
          }

          let result: GameResult;
          if (data.type === "absenceClaim") {
              const since = claimableSince(room, senderUserData);
              if (since === undefined || since !== data.since) {
                  ws.send({ type: "claimUnavailable" });
                  return;
              }
              result = data.outcome === "win"
                  ? { resultType: "resignation", reason: "disconnect", winColor: senderUserData.color }
                  : { resultType: "draw", reason: "disconnect" };
          } else {
              result = {
                  resultType: "resignation",
                  winColor: senderUserData.color === "white" ? "black" : "white",
                  ...(data.leave && !room.botSettings?.enabled ? { reason: "leave" } : {}),
              };
          }

          room.gameState.gameEnded = true;
          room.gameState.drawOffer = undefined;
          room.gameState.gameResult = result;
          clearRoomTimer(roomId);
          void saveGameToDatabase(room, roomId);

          const winner = result.winColor === "white" ? "White" : "Black";
          const message = result.resultType === "draw" ? "Draw!"
              : result.reason ? `Opponent left. ${winner} wins!` : `Resignation! ${winner} wins!`;
          for (const { id, userData, spectator } of getRoomRecipients(room)) {
              if (!userData.isConnected) continue;
              userData.ws.send({
                  type: "gameResult",
                  gameResult: result,
                  from: senderUserData.userName,
                  userId: senderUserId,
                  gameState: getRecipientGameState(room, id, spectator),
                  time: Date.now()
              });
              userData.ws.send({ system: true, message, type: "gameEnd" });
          }
      }
  },

  close(ws) {
    const { roomId } = ws.data.query;
    const room = rooms.get(roomId);
    if (!room) return;

    let disconnectedUserId: string | null = null;
    let disconnectedUserName = ws.data.query.userName;

    for (const [userId, userData] of room.users) {
      if (userData.ws.raw === ws.raw) {
        disconnectedUserId = userId;
        disconnectedUserName = userData.userName;
        break;
      }
    }

    if (!disconnectedUserId) {
      leaveSpectator(room, ws);
      return;
    }

    // Проверяем, остались ли подключенные игроки
    let connectedUsers = 0;
    for (const [userId, userData] of room.users) {
      if (userId !== disconnectedUserId) {
        if (userData.isConnected) {
          connectedUsers++;
          userData.ws.send({ system: true, message: `${disconnectedUserName} disconnected` });
        }
      } else {
        if (userData.ws.raw === ws.raw) {
          userData.isConnected = false;
          userData.disconnectedAt = Date.now();
        }
      }
    }

    if (room.rematch?.status === "pending") room.rematch = undefined;
    syncRematch(room);

    // A paused room needs a heartbeat only while a player is still connected.
    if (connectedUsers === 0) {
      clearRoomTimer(roomId);
    }

    syncSpectators(room);
    updateMetrics();
  }
});

const PORT = process.env.PORT ? parseInt(process.env.PORT) : 4000;

try {
  await chessBot.start();
  console.log('[chess-bot] Stockfish engine started');
  await gameAnalysisService.start();
  console.log('[game-analysis] Stockfish engine started');
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error('[stockfish] Failed to start Stockfish engine:', message);
  process.exit(1);
}

app.listen(PORT);
console.log(`Server is running on port ${PORT}`);

let isShuttingDown = false;

const shutdown = async (signal: string): Promise<void> => {
  if (isShuttingDown) {
    return;
  }

  isShuttingDown = true;
  console.log(`Received ${signal}. Shutting down...`);

  try {
    await chessBot.stop();
    console.log('[chess-bot] Stockfish engine stopped');
    await gameAnalysisService.stop();
    console.log('[game-analysis] Stockfish engine stopped');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('[stockfish] Error during shutdown:', message);
  }

  process.exit(0);
};

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});

process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});
