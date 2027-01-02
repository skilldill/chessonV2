import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { adminRequest, API_BASE_URL, GAME_BASE_URL } from './api';
import { DailyChartSection } from './DailyChartSection';
import { GameAnalysesSection } from './GameAnalysesSection';
import { PuzzleDeletionDialog, type BlockedPuzzle } from './PuzzleDeletionDialog';
import { LiveGames, useLiveGames } from './LiveGames';
import { TournamentsSection } from './TournamentsSection';

type OverviewStats = {
  totalGames: number;
  quickPlayAttempts: number;
  gamesWithResult: number;
  totalRegisteredUsers: number;
  totalGameAnalyses: number;
  uniqueAnalysisViewers: number;
  playedOnlineTournaments: number;
};

type AdminUser = {
  id: string;
  login: string;
  email: string;
  name: string | null;
  avatar: string;
  gamesPlayed: number;
  emailVerified: boolean;
  signupConsent?: { acceptedAt: string; version: string; language: 'ru' | 'en' } | null;
  isBlocked: boolean;
  blockedReason: string | null;
  blockedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

type AdminPuzzle = {
  id: string;
  sourceGameId: string;
  sourcePly: number;
  sideToMove: 'white' | 'black';
  solutionLength: number;
  difficulty: 'easy' | 'medium' | 'hard';
  themes: string[];
  status: 'draft' | 'published' | 'rejected';
  likesCount: number;
  dislikesCount: number;
  isBlocked: boolean;
  blockedAt: string | null;
  blockedReason: string | null;
  createdAt: string;
};

type Pagination = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

type PuzzleImportResult = {
  success: true;
  importedCount: number;
  duplicateCount: number;
  invalidCount: number;
  totalCount: number;
  errors: Array<{
    index: number;
    sourceGameId?: string;
    error: string;
  }>;
};

function App() {
  const [activeTab, setActiveTab] = useState<'overview' | 'live' | 'tournaments' | 'analyses' | 'puzzles' | 'users'>('overview');
  const [refreshKey, setRefreshKey] = useState(0);
  const live = useLiveGames(refreshKey, activeTab === 'live');
  const [overview, setOverview] = useState<OverviewStats | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [puzzles, setPuzzles] = useState<AdminPuzzle[]>([]);
  const [usersPagination, setUsersPagination] = useState<Pagination | null>(null);
  const [puzzlesPagination, setPuzzlesPagination] = useState<Pagination | null>(null);
  const [loadingStats, setLoadingStats] = useState(true);
  const [loadingUsers, setLoadingUsers] = useState(true);
  const [loadingPuzzles, setLoadingPuzzles] = useState(true);
  const [actionUserId, setActionUserId] = useState<string | null>(null);
  const [puzzleBusy, setPuzzleBusy] = useState(false);
  const [totalPuzzles, setTotalPuzzles] = useState<number | null>(null);
  const [deletion, setDeletion] = useState<{ puzzles: BlockedPuzzle[]; bulk: boolean } | null>(null);
  const [deleteMessage, setDeleteMessage] = useState('');
  const puzzleRequest = useRef(0);
  const [error, setError] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [blockedFilter, setBlockedFilter] = useState<'all' | 'blocked' | 'active'>('all');
  const [verifiedFilter, setVerifiedFilter] = useState<'all' | 'verified' | 'unverified'>('all');
  const [page, setPage] = useState(1);
  const [puzzlesPage, setPuzzlesPage] = useState(1);
  const [puzzleStatusFilter, setPuzzleStatusFilter] = useState<'all' | 'draft' | 'published' | 'rejected'>('all');
  const [puzzleBlockedFilter, setPuzzleBlockedFilter] = useState<'all' | 'active' | 'blocked'>('all');
  const [puzzleImportFile, setPuzzleImportFile] = useState<File | null>(null);
  const [puzzleImportResult, setPuzzleImportResult] = useState<PuzzleImportResult | null>(null);
  const [importingPuzzles, setImportingPuzzles] = useState(false);

  const loadStats = useCallback(async () => {
    setLoadingStats(true);
    try {
      const data = await adminRequest<{ success: true; stats: OverviewStats }>('/admin/stats/overview');
      setOverview(data.stats);
    } finally {
      setLoadingStats(false);
    }
  }, []);

  const loadUsers = useCallback(async () => {
    setLoadingUsers(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: '20',
        blocked: blockedFilter,
        verified: verifiedFilter
      });

      if (search.trim()) {
        params.set('search', search.trim());
      }

      const data = await adminRequest<{
        success: true;
        users: AdminUser[];
        pagination: Pagination;
      }>(`/admin/users?${params.toString()}`);

      setUsers(data.users);
      setUsersPagination(data.pagination);
    } finally {
      setLoadingUsers(false);
    }
  }, [blockedFilter, page, search, verifiedFilter]);

  const loadPuzzles = useCallback(async () => {
    const request = ++puzzleRequest.current;
    setLoadingPuzzles(true);
    try {
      const params = new URLSearchParams({
        page: String(puzzlesPage),
        limit: '50',
        status: puzzleStatusFilter,
        blocked: puzzleBlockedFilter,
      });

      const data = await adminRequest<{
        success: true;
        puzzles: AdminPuzzle[];
        totalPuzzles: number;
        pagination: Pagination;
      }>(`/admin/puzzles?${params.toString()}`);

      if (request !== puzzleRequest.current) return;
      setTotalPuzzles(data.totalPuzzles ?? data.pagination.total);
      if (puzzlesPage > Math.max(1, data.pagination.totalPages)) {
        setPuzzlesPage(Math.max(1, data.pagination.totalPages));
        return;
      }
      setPuzzles(data.puzzles);
      setPuzzlesPagination(data.pagination);
    } finally {
      if (request === puzzleRequest.current) setLoadingPuzzles(false);
    }
  }, [puzzleBlockedFilter, puzzleStatusFilter, puzzlesPage]);

  const refreshAll = useCallback(async () => {
    setError(null);
    try {
      await Promise.all([loadStats(), loadUsers(), loadPuzzles()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
    }
  }, [loadPuzzles, loadStats, loadUsers]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    setPage(1);
  }, [search, blockedFilter, verifiedFilter]);

  useEffect(() => {
    setPuzzlesPage(1);
  }, [puzzleBlockedFilter, puzzleStatusFilter]);

  const executeUserAction = useCallback(
    async (userId: string, runner: () => Promise<void>) => {
      setActionUserId(userId);
      setError(null);
      try {
        await runner();
        await Promise.all([loadUsers(), loadStats()]);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unknown error');
      } finally {
        setActionUserId(null);
      }
    },
    [loadStats, loadUsers]
  );

  const handleBlock = useCallback(
    async (user: AdminUser) => {
      const reason = window.prompt('Reason for blocking (optional):', user.blockedReason || '');
      await executeUserAction(user.id, async () => {
        await adminRequest(`/admin/users/${user.id}/block`, {
          method: 'PATCH',
          body: JSON.stringify({ reason: reason || undefined })
        });
      });
    },
    [executeUserAction]
  );

  const handleUnblock = useCallback(
    async (user: AdminUser) => {
      await executeUserAction(user.id, async () => {
        await adminRequest(`/admin/users/${user.id}/unblock`, { method: 'PATCH' });
      });
    },
    [executeUserAction]
  );

  const handleDelete = useCallback(
    async (user: AdminUser) => {
      const confirmed = window.confirm(
        `Delete user ${user.login}? Their games will be kept with an anonymous player in their place. This cannot be undone.`
      );
      if (!confirmed) {
        return;
      }

      await executeUserAction(user.id, async () => {
        await adminRequest(`/admin/users/${user.id}`, { method: 'DELETE' });
      });
    },
    [executeUserAction]
  );

  const handleResendVerification = useCallback(
    async (user: AdminUser) => {
      await executeUserAction(user.id, async () => {
        await adminRequest(`/admin/users/${user.id}/resend-verification`, { method: 'PATCH' });
      });
    },
    [executeUserAction]
  );

  const handleEdit = useCallback(
    async (user: AdminUser) => {
      const nameValue = window.prompt('Name:', user.name || '');
      if (nameValue === null) {
        return;
      }

      const avatarValue = window.prompt('Avatar index/string:', user.avatar || '0');
      if (avatarValue === null) {
        return;
      }

      const verifiedValue = window.confirm('Email should be marked as verified? (OK = verified, Cancel = unverified)');

      await executeUserAction(user.id, async () => {
        await adminRequest(`/admin/users/${user.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: nameValue,
            avatar: avatarValue,
            emailVerified: verifiedValue
          })
        });
      });
    },
    [executeUserAction]
  );

  const executePuzzleAction = useCallback(
    async (runner: () => Promise<void>) => {
      setPuzzleBusy(true);
      setDeleteMessage('');
      setError(null);
      try {
        await runner();
        await loadPuzzles();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unknown error');
      } finally {
        setPuzzleBusy(false);
      }
    },
    [loadPuzzles]
  );

  const handleBlockPuzzle = useCallback(
    async (puzzle: AdminPuzzle) => {
      const reason = window.prompt('Reason for blocking (optional):', puzzle.blockedReason || '');
      if (reason === null) return;
      await executePuzzleAction(async () => {
        await adminRequest(`/admin/puzzles/${puzzle.id}/block`, {
          method: 'PATCH',
          body: JSON.stringify({ reason: reason || undefined }),
        });
      });
    },
    [executePuzzleAction]
  );

  const handleUnblockPuzzle = useCallback(
    async (puzzle: AdminPuzzle) => {
      await executePuzzleAction(async () => {
        await adminRequest(`/admin/puzzles/${puzzle.id}/unblock`, { method: 'PATCH' });
      });
    },
    [executePuzzleAction]
  );

  async function reviewDeletion(puzzle?: AdminPuzzle) {
    setPuzzleBusy(true);
    setError(null);
    setDeleteMessage('');
    try {
      const { puzzles: selection } = await adminRequest<{ puzzles: BlockedPuzzle[] }>(
        '/admin/puzzles/blocked' + (puzzle ? `?id=${puzzle.id}` : '')
      );
      if (!selection.length || selection.some(item => !item.isBlocked) ||
          (puzzle && (selection.length !== 1 || selection[0]._id !== puzzle.id))) {
        throw new Error('The selection changed. Refresh puzzles and try again.');
      }
      setDeletion({ puzzles: selection, bulk: !puzzle });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load blocked puzzles.');
    } finally {
      setPuzzleBusy(false);
    }
  }

  async function confirmDeletion() {
    if (!deletion || puzzleBusy) return;
    const ids = deletion.puzzles.map(item => item._id);
    setPuzzleBusy(true);
    try {
      const { deletedCount } = await adminRequest<{ deletedCount: number }>(
        `/admin/puzzles/${deletion.bulk ? 'blocked' : ids[0]}`, {
          method: 'DELETE',
          body: JSON.stringify({ confirm: true, ids: deletion.bulk ? ids : undefined }),
        }
      );
      setDeleteMessage(`Deleted ${deletedCount} blocked ${deletedCount === 1 ? 'puzzle' : 'puzzles'}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not confirm deletion.');
    } finally {
      setDeletion(null);
      setPuzzleBusy(false);
      await loadPuzzles().catch(() => setError('Could not reload puzzles. Please refresh.'));
    }
  }

  const handleImportPuzzles = useCallback(async () => {
    if (!puzzleImportFile) {
      setError('Choose generated puzzles JSON file first');
      return;
    }

    setImportingPuzzles(true);
    setDeleteMessage('');
    setPuzzleImportResult(null);
    setError(null);

    try {
      const text = await puzzleImportFile.text();
      const parsed = JSON.parse(text) as unknown;
      const puzzlesToImport = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { puzzles?: unknown }).puzzles)
          ? (parsed as { puzzles: unknown[] }).puzzles
          : null;

      if (!puzzlesToImport) {
        throw new Error('JSON must be an array of puzzles or an object with puzzles array');
      }

      const result = await adminRequest<PuzzleImportResult>('/admin/puzzles/import', {
        method: 'POST',
        body: JSON.stringify({ puzzles: puzzlesToImport }),
      });

      setPuzzleImportResult(result);
      await loadPuzzles();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown import error');
    } finally {
      setImportingPuzzles(false);
    }
  }, [loadPuzzles, puzzleImportFile]);

  const generatedAt = useMemo(
    () => new Date().toLocaleString(),
    [overview, usersPagination, puzzlesPagination, users, puzzles, loadingStats, loadingUsers, loadingPuzzles]
  );

  const canGoPrev = (usersPagination?.page || 1) > 1;
  const canGoNext = (usersPagination?.page || 1) < (usersPagination?.totalPages || 1);
  const canGoPuzzlesPrev = (puzzlesPagination?.page || 1) > 1;
  const canGoPuzzlesNext = (puzzlesPagination?.page || 1) < (puzzlesPagination?.totalPages || 1);
  const puzzleControlsDisabled = puzzleBusy || importingPuzzles || loadingPuzzles;

  return (
    <div className="page">
      <div className="bg-shape bg-shape-left" />
      <div className="bg-shape bg-shape-right" />

      <main className="panel">
        <header className="header">
          <div>
            <p className="kicker">Chesson Internal</p>
            <h1>Admin Dashboard</h1>
            <p className="hint">Users management + platform statistics</p>
          </div>
          <button className="refresh-btn" onClick={() => {
            setRefreshKey(value => value + 1);
            void refreshAll();
          }} disabled={loadingStats || loadingUsers || loadingPuzzles}>
            {loadingStats || loadingUsers || loadingPuzzles ? 'Refreshing...' : 'Refresh All'}
          </button>
        </header>

        {error && <div className="error-box">Request error: {error}</div>}

        <nav className="tabbar" aria-label="Admin sections">
          <button className={activeTab === 'overview' ? 'tab active' : 'tab'} onClick={() => setActiveTab('overview')}>
            Overview
          </button>
          <button className={activeTab === 'live' ? 'tab active' : 'tab'} onClick={() => setActiveTab('live')}>
            Live games
          </button>
          <button className={activeTab === 'puzzles' ? 'tab active' : 'tab'} onClick={() => setActiveTab('puzzles')}>
            Puzzles
          </button>
          <button className={activeTab === 'tournaments' ? 'tab active' : 'tab'} onClick={() => setActiveTab('tournaments')}>
            Tournaments
          </button>
          <button className={activeTab === 'analyses' ? 'tab active' : 'tab'} onClick={() => setActiveTab('analyses')}>
            Game Analyses
          </button>
          <button className={activeTab === 'users' ? 'tab active' : 'tab'} onClick={() => setActiveTab('users')}>
            Users
          </button>
        </nav>

        <section className="cards-grid">
          <article className="stat-card">
            <p>Completed online tournaments</p>
            <h2>{overview?.playedOnlineTournaments ?? '-'}</h2>
            <button className="btn" onClick={() => setActiveTab('tournaments')}>View tournaments</button>
          </article>
          <article className="stat-card">
            <p>Total games</p>
            <h2>{overview?.totalGames ?? '-'}</h2>
          </article>
          <article className="stat-card">
            <p>Live games</p>
            <h2>{live.games?.length ?? '–'}</h2>
            <button className="btn" onClick={() => setActiveTab('live')}>View live games</button>
            {live.failed && <small>Live count unavailable</small>}
          </article>
          <article className="stat-card">
            <p>Games with result</p>
            <h2>{overview?.gamesWithResult ?? '-'}</h2>
          </article>
          <article className="stat-card">
            <p>Registered users</p>
            <h2>{overview?.totalRegisteredUsers ?? '-'}</h2>
          </article>
          <article className="stat-card">
            <p>Total puzzles</p>
            <h2>{totalPuzzles ?? '-'}</h2>
          </article>
          <article className="stat-card">
            <p>Quick play searches</p>
            <h2>{overview?.quickPlayAttempts ?? '-'}</h2>
            <small>All attempts, including cancelled searches</small>
          </article>
        </section>

        {activeTab === 'live' && <LiveGames {...live} />}

        {activeTab === 'overview' && <DailyChartSection kind="games" refreshKey={refreshKey} />}
        {activeTab === 'overview' && <DailyChartSection kind="players" refreshKey={refreshKey} />}
        {activeTab === 'overview' && <DailyChartSection kind="friendships" refreshKey={refreshKey} />}
        {activeTab === 'overview' && <DailyChartSection kind="puzzles" refreshKey={refreshKey} />}
        {activeTab === 'overview' && <DailyChartSection kind="analyses" refreshKey={refreshKey} />}
        {activeTab === 'overview' && <DailyChartSection kind="clock" refreshKey={refreshKey} />}

        {activeTab === 'analyses' && (
          <GameAnalysesSection
            refreshKey={refreshKey}
            totalAnalyses={overview?.totalGameAnalyses}
            uniqueViewers={overview?.uniqueAnalysisViewers}
          />
        )}

        {activeTab === 'tournaments' && <TournamentsSection refreshKey={refreshKey} />}

        {activeTab === 'puzzles' && <section className="users-section">
          <div className="users-toolbar">
            <div>
              <h3>Puzzles</h3>
              <p className="hint">Generated tasks, user rating and publishing safety</p>
            </div>
            <div className="toolbar-controls">
              <select disabled={puzzleBusy} value={puzzleStatusFilter} onChange={(e) => setPuzzleStatusFilter(e.target.value as typeof puzzleStatusFilter)}>
                <option value="all">All statuses</option>
                <option value="draft">Draft</option>
                <option value="published">Published</option>
                <option value="rejected">Rejected</option>
              </select>
              <select disabled={puzzleBusy} value={puzzleBlockedFilter} onChange={(e) => setPuzzleBlockedFilter(e.target.value as typeof puzzleBlockedFilter)}>
                <option value="all">All puzzles</option>
                <option value="active">Only active</option>
                <option value="blocked">Only blocked</option>
              </select>
              <button className="btn" onClick={() => void loadPuzzles()} disabled={puzzleControlsDisabled}>
                Refresh puzzles
              </button>
              {puzzleBlockedFilter === 'blocked' && puzzleStatusFilter === 'all' && (
                <button className="btn danger" onClick={() => void reviewDeletion()}
                  disabled={puzzleControlsDisabled || !puzzlesPagination?.total}>
                  Delete all blocked
                </button>
              )}
            </div>
          </div>

          <div className="import-panel">
            <div>
              <h4>Import generated puzzles</h4>
              <p className="hint">Upload JSON produced by local FEN generator. Existing sourceGameId + sourcePly pairs are skipped.</p>
              {puzzleImportFile && <p className="selected-file">Selected: {puzzleImportFile.name}</p>}
            </div>
            <div className="import-controls">
              <input
                type="file"
                accept="application/json,.json"
                onChange={(event) => {
                  setPuzzleImportFile(event.target.files?.[0] || null);
                  setPuzzleImportResult(null);
                  setError(null);
                }}
              />
              <button className="btn success" onClick={() => void handleImportPuzzles()} disabled={!puzzleImportFile || puzzleControlsDisabled}>
                {importingPuzzles ? 'Importing...' : 'Import JSON'}
              </button>
            </div>
            {puzzleImportResult && (
              <div className="import-result">
                Imported {puzzleImportResult.importedCount} / {puzzleImportResult.totalCount}. Duplicates: {puzzleImportResult.duplicateCount}. Invalid: {puzzleImportResult.invalidCount}.
                {puzzleImportResult.errors.length > 0 && (
                  <div className="import-errors">
                    {puzzleImportResult.errors.map((item) => (
                      <div key={`${item.index}-${item.sourceGameId || 'unknown'}`}>
                        #{item.index + 1} {item.sourceGameId ? `(${item.sourceGameId}) ` : ''}{item.error}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {deleteMessage && <p className="import-result" role="status">{deleteMessage}</p>}
          {deletion && (
            <PuzzleDeletionDialog {...deletion} deleting={puzzleBusy}
              onCancel={() => setDeletion(null)} onConfirm={() => void confirmDeletion()} />
          )}
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Source</th>
                  <th>Side</th>
                  <th>Difficulty</th>
                  <th>Line</th>
                  <th>Rating</th>
                  <th>Status</th>
                  <th>Created</th>
                  <th>Link</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {loadingPuzzles ? (
                  <tr>
                    <td colSpan={9} className="empty">Loading puzzles...</td>
                  </tr>
                ) : puzzles.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="empty">No puzzles found</td>
                  </tr>
                ) : (
                  puzzles.map((puzzle) => {
                    const puzzleUrl = `${GAME_BASE_URL}/puzzles/${encodeURIComponent(puzzle.id)}`;
                    const analysisUrl = `${GAME_BASE_URL}/analyze/${encodeURIComponent(puzzle.sourceGameId)}`;

                    return (
                      <tr key={puzzle.id}>
                        <td>
                          <div className="mono-cell">{puzzle.sourceGameId}</div>
                          <div className="subtle">ply {puzzle.sourcePly}</div>
                        </td>
                        <td>{puzzle.sideToMove}</td>
                        <td>{puzzle.difficulty}</td>
                        <td>{puzzle.solutionLength} plies</td>
                        <td>
                          <span className="rating-cell">👍 {puzzle.likesCount}</span>
                          <span className="rating-cell">👎 {puzzle.dislikesCount}</span>
                        </td>
                        <td>
                          <span className={`pill ${puzzle.isBlocked ? 'blocked' : 'active'}`}>
                            {puzzle.isBlocked ? 'Blocked' : puzzle.status}
                          </span>
                        </td>
                        <td>{new Date(puzzle.createdAt).toLocaleString()}</td>
                        <td>
                          <div className="actions">
                            <a className="analysis-link" href={puzzleUrl} target="_blank" rel="noreferrer">Open puzzle</a>
                            <a className="analysis-link" href={analysisUrl} target="_blank" rel="noreferrer">Analysis</a>
                          </div>
                        </td>
                        <td>
                          {puzzle.isBlocked ? (
                            <div className="actions">
                              <button className="btn success" onClick={() => void handleUnblockPuzzle(puzzle)} disabled={puzzleControlsDisabled}>
                                Unblock
                              </button>
                              <button className="btn danger" onClick={() => void reviewDeletion(puzzle)} disabled={puzzleControlsDisabled}>
                                Delete
                              </button>
                            </div>
                          ) : (
                            <button
                              className="btn warning"
                              onClick={() => void handleBlockPuzzle(puzzle)}
                              disabled={puzzleControlsDisabled}
                            >
                              Block
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className="pagination-row">
            <span>
              Page {puzzlesPagination?.page || 1} / {puzzlesPagination?.totalPages || 1} | Total puzzles: {puzzlesPagination?.total || 0}
            </span>
            <div className="actions">
              <button className="btn" disabled={!canGoPuzzlesPrev || puzzleControlsDisabled} onClick={() => setPuzzlesPage((p) => p - 1)}>
                Prev
              </button>
              <button className="btn" disabled={!canGoPuzzlesNext || puzzleControlsDisabled} onClick={() => setPuzzlesPage((p) => p + 1)}>
                Next
              </button>
            </div>
          </div>
        </section>}

        {activeTab === 'users' && <section className="users-section">
          <div className="users-toolbar">
            <h3>Users</h3>
            <div className="toolbar-controls">
              <input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search by login/email/name"
              />
              <button
                className="btn"
                onClick={() => {
                  setSearch(searchInput);
                  setPage(1);
                }}
              >
                Search
              </button>
              <select value={blockedFilter} onChange={(e) => setBlockedFilter(e.target.value as typeof blockedFilter)}>
                <option value="all">All users</option>
                <option value="active">Only active</option>
                <option value="blocked">Only blocked</option>
              </select>
              <select value={verifiedFilter} onChange={(e) => setVerifiedFilter(e.target.value as typeof verifiedFilter)}>
                <option value="all">All emails</option>
                <option value="verified">Verified</option>
                <option value="unverified">Unverified</option>
              </select>
            </div>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Login</th>
                  <th>Email</th>
                  <th>Name</th>
                  <th>Games played</th>
                  <th>Status</th>
                  <th>Verified</th>
                  <th>Signup consent</th>
                  <th>Created</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {loadingUsers ? (
                  <tr>
                    <td colSpan={9} className="empty">Loading users...</td>
                  </tr>
                ) : users.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="empty">No users found</td>
                  </tr>
                ) : (
                  users.map((user) => (
                    <tr key={user.id}>
                      <td>{user.login}</td>
                      <td>{user.email}</td>
                      <td>{user.name || '-'}</td>
                      <td>{user.gamesPlayed}</td>
                      <td>
                        <span className={user.isBlocked ? 'pill blocked' : 'pill active'}>
                          {user.isBlocked ? 'Blocked' : 'Active'}
                        </span>
                      </td>
                      <td>
                        <span className={user.emailVerified ? 'pill verified' : 'pill unverified'}>
                          {user.emailVerified ? 'Verified' : 'Unverified'}
                        </span>
                      </td>
                      <td>
                        {user.signupConsent ? (
                          <span
                            className="pill verified"
                            title={`${new Date(user.signupConsent.acceptedAt).toLocaleString()} · ${user.signupConsent.language.toUpperCase()} · v${user.signupConsent.version}`}
                          >
                            Recorded
                          </span>
                        ) : user.signupConsent === null ? (
                          <span className="pill unverified">No record</span>
                        ) : '—'}
                      </td>
                      <td>{new Date(user.createdAt).toLocaleDateString()}</td>
                      <td>
                        <div className="actions">
                          <button
                            className="btn"
                            onClick={() => void handleEdit(user)}
                            disabled={actionUserId === user.id}
                          >
                            Edit
                          </button>
                          {!user.emailVerified && (
                            <button
                              className="btn"
                              onClick={() => void handleResendVerification(user)}
                              disabled={actionUserId === user.id}
                            >
                              Resend verification
                            </button>
                          )}
                          {user.isBlocked ? (
                            <button
                              className="btn success"
                              onClick={() => void handleUnblock(user)}
                              disabled={actionUserId === user.id}
                            >
                              Unblock
                            </button>
                          ) : (
                            <button
                              className="btn warning"
                              onClick={() => void handleBlock(user)}
                              disabled={actionUserId === user.id}
                            >
                              Block
                            </button>
                          )}
                          <button
                            className="btn danger"
                            onClick={() => void handleDelete(user)}
                            disabled={actionUserId === user.id}
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="pagination-row">
            <span>
              Page {usersPagination?.page || 1} / {usersPagination?.totalPages || 1} | Total users: {usersPagination?.total || 0}
            </span>
            <div className="actions">
              <button className="btn" disabled={!canGoPrev || loadingUsers} onClick={() => setPage((p) => p - 1)}>
                Prev
              </button>
              <button className="btn" disabled={!canGoNext || loadingUsers} onClick={() => setPage((p) => p + 1)}>
                Next
              </button>
            </div>
          </div>
        </section>}

        <footer className="footer-row">
          <span>API base: {API_BASE_URL}</span>
          <span>Updated: {generatedAt}</span>
        </footer>
      </main>
    </div>
  );
}

export default App;
