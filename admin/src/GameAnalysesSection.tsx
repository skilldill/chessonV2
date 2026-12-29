import { useEffect, useState } from 'react';
import { adminRequest, GAME_BASE_URL } from './api';
import { DailyChartSection } from './DailyChartSection';

type AdminAnalysis = {
  id: string;
  gameId: string;
  status: 'running' | 'done' | 'failed';
  progressCurrent: number;
  progressTotal: number;
  finishedAt: string | null;
  createdAt: string;
  bestMoveText: string | null;
};

export function GameAnalysesSection({ refreshKey, totalAnalyses, uniqueViewers }: {
  refreshKey: number;
  totalAnalyses?: number;
  uniqueViewers?: number;
}) {
  const [analyses, setAnalyses] = useState<AdminAnalysis[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setAnalyses(null);
    setError(null);
    void adminRequest<{ success: true; analyses: AdminAnalysis[] }>('/admin/analyses?limit=30', { signal: controller.signal })
      .then(response => { if (!controller.signal.aborted) setAnalyses(response.analyses); })
      .catch(err => { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'Request failed'); });
    return () => controller.abort();
  }, [refreshKey]);

  return (
    <>
      <section className="cards-grid" aria-label="Game analysis statistics">
        <article className="stat-card">
          <p>Unique game analyses</p>
          <h2>{totalAnalyses ?? '-'}</h2>
        </article>
        <article className="stat-card">
          <p>Analysis unique viewers</p>
          <h2>{uniqueViewers ?? '-'}</h2>
        </article>
      </section>
      <DailyChartSection kind="analyses" refreshKey={refreshKey} />
      <section className="users-section" aria-labelledby="analyses-heading">
        <div className="users-toolbar">
          <div>
            <h3 id="analyses-heading">Game analyses</h3>
            <p className="hint">Latest unique analyses with direct links</p>
          </div>
        </div>
        {error ? <div className="error-box" role="alert">Could not load analyses. {error}</div> : (
          <div className="table-wrap" aria-busy={!analyses}>
            <table>
              <thead>
                <tr>
                  <th>Game ID</th>
                  <th>Status</th>
                  <th>Progress</th>
                  <th>Best move</th>
                  <th>Created</th>
                  <th>Finished</th>
                  <th>Link</th>
                </tr>
              </thead>
              <tbody>
                {!analyses ? (
                  <tr><td colSpan={7} className="empty">Loading analyses...</td></tr>
                ) : analyses.length === 0 ? (
                  <tr><td colSpan={7} className="empty">No analyses found</td></tr>
                ) : analyses.map(analysis => (
                  <tr key={analysis.id}>
                    <td className="mono-cell">{analysis.gameId}</td>
                    <td><span className={`pill ${analysis.status}`}>{analysis.status}</span></td>
                    <td>{analysis.progressCurrent} / {analysis.progressTotal}</td>
                    <td>{analysis.bestMoveText || '-'}</td>
                    <td>{new Date(analysis.createdAt).toLocaleString()}</td>
                    <td>{analysis.finishedAt ? new Date(analysis.finishedAt).toLocaleString() : '-'}</td>
                    <td>
                      <a className="analysis-link" href={`${GAME_BASE_URL}/analyze/${encodeURIComponent(analysis.gameId)}`} target="_blank" rel="noreferrer">
                        Open analysis
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
