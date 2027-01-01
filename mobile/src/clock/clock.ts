export type Color = 'white' | 'black';
export type Control = { seconds: number; increment: number };
export type Settings = Record<Color, Control>;
export type Game = {
  settings: Settings;
  bottom: Color;
  remaining: Record<Color, number>;
  moves: Record<Color, number>;
  turn: Color | null;
  startedAt: number | null;
};

const storageKey = 'chesson-mobile-clock-v1';
export const other = (color: Color): Color => color === 'white' ? 'black' : 'white';

export function newGame(settings: Settings, bottom: Color): Game {
  return {
    settings, bottom,
    remaining: { white: settings.white.seconds * 1000, black: settings.black.seconds * 1000 },
    moves: { white: 0, black: 0 },
    turn: null, startedAt: null,
  };
}

export function remainingTime(game: Game, color: Color, now: number) {
  const elapsed = game.turn === color && game.startedAt !== null ? Math.max(0, now - game.startedAt) : 0;
  return Math.max(0, game.remaining[color] - elapsed);
}

export function expired(game: Game, now: number) {
  return game.turn !== null && remainingTime(game, game.turn, now) === 0;
}

export function pause(game: Game, now: number): Game {
  if (!game.turn || game.startedAt === null) return game;
  return {
    ...game, startedAt: null,
    remaining: { ...game.remaining, [game.turn]: remainingTime(game, game.turn, now) },
  };
}

export function press(game: Game, color: Color, now: number): Game {
  // The opening press starts the opponent's clock without counting a move.
  if (!game.turn) return { ...game, turn: other(color), startedAt: now };
  if (game.startedAt === null || game.turn !== color) return game;
  const left = remainingTime(game, color, now);
  if (!left) return pause(game, now);
  return {
    ...game, turn: other(color), startedAt: now,
    remaining: { ...game.remaining, [color]: left + game.settings[color].increment * 1000 },
    moves: { ...game.moves, [color]: game.moves[color] + 1 },
  };
}

export function formatTime(ms: number) {
  const pad = (n: number) => String(n).padStart(2, '0');
  if (ms > 0 && ms <= 9900) return '00:0' + (Math.ceil(ms / 100) / 10).toFixed(1);
  const seconds = Math.ceil(ms / 1000);
  const hours = Math.floor(seconds / 3600);
  return (hours ? hours + ':' : '') + pad(Math.floor(seconds / 60) % 60) + ':' + pad(seconds % 60);
}

export function save(game: Game) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(game));
  } catch { /* The clock still works when storage is disabled. */ }
}

export function restore(): Game {
  try {
    const game: Game = JSON.parse(localStorage.getItem(storageKey) || 'null');
    const colors: Color[] = ['white', 'black'];
    if (game && colors.includes(game.bottom) && (!game.turn || colors.includes(game.turn))
      && (game.startedAt === null || (game.turn && Number.isFinite(game.startedAt)))
      && colors.every(c => game.settings[c].seconds > 0 && game.settings[c].increment >= 0
        && Number.isFinite(game.remaining[c]) && Number.isInteger(game.moves[c]))) {
      return game;
    }
  } catch { /* Ignore unreadable data. */ }
  const standard = { seconds: 300, increment: 3 };
  return newGame({ white: standard, black: standard }, 'white');
}
