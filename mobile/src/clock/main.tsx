import { useEffect, useState, type ButtonHTMLAttributes } from 'react';
import { createRoot } from 'react-dom/client';
import { useTranslation } from 'react-i18next';
import '../registerClock';
import '../i18n';
import { expired, formatTime, newGame, other, pause, press, remainingTime, restore, save, type Color, type Game } from './clock';
import { syncClockOpens } from './opens';
import { OfflineHome } from './OfflineHome';
import { SettingsSheet } from './SettingsSheet';
import './clock.css';

const paths = {
  home: 'M20 12H4m7-7-7 7 7 7',
  reset: 'M3 11a9 9 0 1 1 2.4 7M3 4v7h7',
  swap: 'M7 20V4m-4 4 4-4 4 4m6-4v16m-4-4 4 4 4-4',
  settings: 'M3 7h3m5 0h10M3 17h10m5 0h3M6 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0m7 10a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0',
  play: 'M6 4v16l13-8Z',
  pause: 'M6 5h3v14H6zm9 0h3v14h-3z',
};

function Icon({ name }: { name: keyof typeof paths }) {
  return <svg width="23" height="23" viewBox="0 0 24 24" aria-hidden="true"
    fill={name === 'pause' || name === 'play' ? 'currentColor' : 'none'} stroke="currentColor"
    strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8"><path d={paths[name]} /></svg>;
}

// Switch immediately on contact. Native keyboard and accessibility clicks have detail 0.
function onPress(action: () => void): ButtonHTMLAttributes<HTMLButtonElement> {
  return {
    onPointerDown: event => {
      if (event.isPrimary && event.button === 0 && !event.currentTarget.disabled) action();
    },
    onClick: event => { if (event.detail === 0) action(); },
  };
}

function Player({ color, game, now, hit }: {
  color: Color; game: Game; now: number; hit: () => void;
}) {
  const { t } = useTranslation();
  const turn = game.turn === color;
  const status = !game.turn ? 'press' : expired(game, now) ? (turn ? 'out' : 'won')
    : game.startedAt === null ? 'pause' : turn ? 'active' : 'wait';
  const time = formatTime(remainingTime(game, color, now));
  return (
    <button className={'player ' + color + ' ' + status} disabled={status !== 'press' && status !== 'active'}
      {...onPress(hit)}>
      <span className="info">
        <span className="side">
          <svg width="20" height="22" viewBox="0 0 24 24" role="img" aria-label={t('clock.' + color)}>
            <path d="M5 18c0-4 4-4 4-9a4 4 0 1 1 6 0c0 5 4 5 4 9ZM4 21h16" stroke="currentColor" strokeLinejoin="round" strokeLinecap="round" strokeWidth="1.8" fill={color === 'white' ? '#fff' : '#121119'} />
          </svg>
          {t('clock.moves')} {game.moves[color]}
        </span>
        <span className="bonus">+{game.settings[color].increment} {t('clock.unit')}</span>
      </span>
      <span className="face">
        <span className={'digits' + (time.length > 5 ? ' long' : '')}>{time}</span>
        <span className="status">{t('clock.' + status)}</span>
      </span>
      <span className="brand" aria-hidden="true">chesson.me</span>
    </button>
  );
}

function useScreenAwake(running: boolean) {
  useEffect(() => {
    if (!running || !navigator.wakeLock) return;
    let disposed = false;
    let lock: WakeLockSentinel | undefined;
    async function acquire() {
      if (document.hidden || (lock && !lock.released)) return;
      try {
        lock = await navigator.wakeLock.request('screen');
        if (disposed) void lock.release();
      } catch { /* Power-saving mode can prevent wake locks. */ }
    }
    void acquire();
    document.addEventListener('visibilitychange', acquire);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', acquire);
      void lock?.release();
    };
  }, [running]);
}

function Clock() {
  const { t } = useTranslation();
  const [game, setGame] = useState(restore);
  const [now, setNow] = useState(Date.now);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const finished = expired(game, now);
  const running = game.startedAt !== null && !finished;
  useScreenAwake(running);

  useEffect(() => { document.title = t('clock.title') + ' · ChessOn.Me'; }, [t]);
  useEffect(() => { save(game); }, [game]);
  useEffect(() => {
    if (game.startedAt === null || !game.turn) return;
    const turn = game.turn;
    let id: number;
    const tick = () => {
      window.clearTimeout(id);
      const time = Date.now();
      const left = remainingTime(game, turn, time);
      setNow(time);
      if (!left) {
        setGame(pause(game, time));
        return;
      }
      // Schedule only the next visible digit change. Recalculate after sleep.
      const unit = left <= 10000 ? 100 : 1000;
      const delay = left % unit || unit;
      id = window.setTimeout(tick, delay);
    };
    tick();
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('pageshow', tick);
    return () => {
      window.clearTimeout(id);
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('pageshow', tick);
    };
  }, [game]);

  function update(next: Game, time = Date.now()) {
    setNow(time);
    setGame(next);
  }
  function toggle() {
    const time = Date.now();
    if (game.startedAt !== null) update(pause(game, time), time);
    else if (!finished) update({ ...game, turn: game.turn ?? 'white', startedAt: time }, time);
  }
  function reset() {
    const stopped = pause(game, Date.now());
    if (game.turn && !finished && !window.confirm(t('clock.resetPrompt'))) update(stopped);
    else update(newGame(game.settings, game.bottom));
  }
  function home() {
    const stopped = pause(game, Date.now());
    update(stopped);
    save(stopped);
    window.location.assign('/');
  }
  const player = (color: Color) => <Player color={color} game={game} now={now}
    hit={() => { const time = Date.now(); update(press(game, color, time), time); }} />;

  return <main aria-label={t('clock.title')}>
    {player(other(game.bottom))}
    <nav>
      <button aria-label={t('clock.home')} onClick={home}><Icon name="home" /></button>
      {finished ? <span /> : <button aria-label={t('clock.reset')} onClick={reset}><Icon name="reset" /></button>}
      {finished
        ? <button key="restart" className="primary" onClick={reset}><Icon name="reset" />{t('clock.reset')}</button>
        : <button className="primary" {...onPress(toggle)}>
            <Icon name={running ? 'pause' : 'play'} />
            {t(running ? 'clock.pause' : game.turn ? 'clock.resume' : 'clock.start')}
          </button>}
      <button aria-label={t('clock.swap')} disabled={running}
        onClick={() => update({ ...game, bottom: other(game.bottom) })}><Icon name="swap" /></button>
      <button aria-label={t('clock.settings')} onClick={() => {
        update(pause(game, Date.now()));
        setSettingsOpen(true);
      }}><Icon name="settings" /></button>
    </nav>
    {player(game.bottom)}
    {settingsOpen && <SettingsSheet settings={game.settings} started={!!game.turn}
      close={() => setSettingsOpen(false)}
      apply={settings => { update(newGame(settings, game.bottom)); setSettingsOpen(false); }} />}
  </main>;
}

// The worker serves this lightweight entry at the original home URL when offline.
function CachedHome() {
  useEffect(() => {
    document.title = 'ChessOn.Me';
    // A phone can reconnect to Wi-Fi before the internet is reachable.
    const controller = new AbortController();
    async function reconnect() {
      if (document.hidden || !navigator.onLine) return;
      try {
        const response = await fetch('/version.json', { cache: 'no-store', signal: controller.signal });
        if (response.ok && (await response.json()).buildId) {
          // Restoring the menu is still the same visit, not a new app launch.
          history.replaceState({ ...history.state, restoringOfflineHome: true }, '');
          window.location.reload();
        }
      } catch { /* Stay on the offline home while the site is unreachable. */ }
    }
    const timer = window.setInterval(reconnect, 15000);
    window.addEventListener('online', reconnect);
    window.addEventListener('pageshow', reconnect);
    document.addEventListener('visibilitychange', reconnect);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener('online', reconnect);
      window.removeEventListener('pageshow', reconnect);
      document.removeEventListener('visibilitychange', reconnect);
    };
  }, []);
  return <OfflineHome />;
}

const clockRoute = ['/clock', '/clock/', '/clock/index.html'].includes(location.pathname);
createRoot(document.getElementById('root')!).render(clockRoute ? <Clock /> : <CachedHome />);
if (clockRoute) void syncClockOpens(true);
