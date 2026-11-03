import { useEffect, useState } from 'react';
import { adminRequest, GAME_BASE_URL } from './api';

type Tournament = {
  id: string;
  title: string;
  participantsCount: number;
  roundsPlayed: number;
  roundsCount: number;
  gamesPlayed: number;
  timeControl: { timeMinutes: number; incrementSeconds: number };
  createdAt: string;
  finishedAt: string | null;
};
type Response = {
  success: true;
  tournaments: Tournament[];
  pagination: { page: number; total: number; totalPages: number };
};

export function TournamentsSection({ refreshKey }: { refreshKey: number }) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Response | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void adminRequest<Response>(`/admin/tournaments?page=${page}&limit=20`, { signal: controller.signal })
      .then(response => { if (!controller.signal.aborted) setData(response); })
      .catch(err => { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'Request failed'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [page, refreshKey]);

  return (
    <section className="users-section">
      <div className="users-toolbar">
        <div>
          <h3>Completed online tournaments</h3>
          <p className="hint">Finished tournaments with at least one completed game. Byes and absent results are excluded. Newest created first.</p>
        </div>
      </div>
      {error && <div className="error-box" role="alert">Request error: {error}</div>}
      <div className="table-wrap" aria-busy={loading}>
        <table>
          <thead><tr>
            <th>Tournament</th><th>Players</th><th>Rounds</th><th>Games played</th><th>Time control</th><th>Created</th><th>Finished</th><th>Link</th>
          </tr></thead>
          <tbody>
            {loading ? <tr><td colSpan={8} className="empty">Loading tournaments...</td></tr> : error ? (
              <tr><td colSpan={8} className="empty">Could not load tournaments. Use Refresh All to retry.</td></tr>
            ) : !data?.tournaments.length ? (
              <tr><td colSpan={8} className="empty">No completed online tournaments yet</td></tr>
            ) : data.tournaments.map(tournament => (
              <tr key={tournament.id}>
                <td>{tournament.title}<div className="subtle mono-cell">{tournament.id}</div></td>
                <td>{tournament.participantsCount}</td>
                <td>{tournament.roundsPlayed} / {tournament.roundsCount}</td>
                <td>{tournament.gamesPlayed}</td>
                <td>{tournament.timeControl.timeMinutes} min + {tournament.timeControl.incrementSeconds} sec</td>
                <td>{new Date(tournament.createdAt).toLocaleString()}</td>
                <td>{tournament.finishedAt ? new Date(tournament.finishedAt).toLocaleString() : '-'}</td>
                <td><a className="analysis-link" href={`${GAME_BASE_URL.replace(/\/$/, '')}/tournaments/${encodeURIComponent(tournament.id)}`} target="_blank" rel="noopener noreferrer">Open tournament</a></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="pagination-row">
        <span>Page {data?.pagination.page ?? page} / {data?.pagination.totalPages ?? 1} | Total tournaments: {data?.pagination.total ?? '-'}</span>
        <div className="actions">
          <button className="btn" disabled={page <= 1 || loading} onClick={() => setPage(value => value - 1)}>Prev</button>
          <button className="btn" disabled={loading || Boolean(error) || page >= (data?.pagination.totalPages ?? 1)} onClick={() => setPage(value => value + 1)}>Next</button>
        </div>
      </div>
    </section>
  );
}
