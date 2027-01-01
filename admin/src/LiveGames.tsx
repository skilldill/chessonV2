import { useEffect, useState } from 'react';
import { adminRequest, GAME_BASE_URL } from './api';

const sources = {
  friend: 'Friend',
  selectedBot: 'Bot',
  quickPlay: 'Quick play',
  quickPlayBot: 'Quick play · Bot',
  tournament: 'Tournament',
};

type LiveGame = {
  roomId: string;
  white: string;
  black: string;
  startedVia: keyof typeof sources;
  startedAt: number;
  ply: number;
  turn: 'white' | 'black';
  spectators: number;
};

export function useLiveGames(refreshKey: number, viewing: boolean) {
  const [games, setGames] = useState<LiveGame[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let request: AbortController | undefined;
    async function refresh() {
      if (document.hidden || request) return;
      const controller = new AbortController();
      request = controller;
      const timeout = window.setTimeout(() => controller.abort(), 8000);
      try {
        const data = await adminRequest<{ games: LiveGame[] }>('/admin/games/live', {
          signal: controller.signal, cache: 'no-store',
        });
        if (request) {
          setGames(data.games);
          setFailed(false);
        }
      } catch {
        if (request) {
          setGames(null);
          setFailed(true);
        }
      } finally {
        window.clearTimeout(timeout);
        request = undefined;
      }
    }
    void refresh();
    const interval = window.setInterval(refresh, viewing ? 5000 : 10000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      request?.abort();
      request = undefined;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [refreshKey, viewing]);

  return { games, failed };
}

export function LiveGames({ games, failed }: ReturnType<typeof useLiveGames>) {
  return (
    <section className="users-section">
      <div className="users-toolbar">
        <div>
          <h3>Live games</h3>
          <p className="hint">Only games with all players connected. Updates every 5 seconds.</p>
        </div>
      </div>
      {failed ? <p className="error-box" role="alert">Could not load live games. Retrying automatically.</p>
        : !games ? <p className="empty">Loading live games…</p>
        : !games.length ? <p className="empty">No games in progress</p>
        : <div className="table-wrap">
          <table>
            <thead><tr>
              <th>White</th><th>Black</th><th>Mode</th><th>Move</th><th>Started</th><th>Viewers</th><th>Link</th>
            </tr></thead>
            <tbody>
              {games.map(game => (
                <tr key={game.roomId}>
                  <td>{game.white}</td>
                  <td>{game.black}</td>
                  <td>{sources[game.startedVia]}</td>
                  <td>{Math.floor(game.ply / 2) + 1} · {game.turn === 'white' ? 'White' : 'Black'}</td>
                  <td>{new Date(game.startedAt).toLocaleTimeString()}</td>
                  <td>{game.spectators}</td>
                  <td><a className="analysis-link" target="_blank" rel="noopener noreferrer"
                    href={`${GAME_BASE_URL.replace(/\/$/, '')}/game/${encodeURIComponent(game.roomId)}?watch=1`}>Watch live ↗</a></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>}
    </section>
  );
}
