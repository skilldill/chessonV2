import { useEffect, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { adminRequest } from './api';

const periods = [
  { value: 'month', label: 'Month' },
  { value: 'quarter', label: 'Quarter' },
  { value: 'year', label: 'Year' },
] as const;

type Period = typeof periods[number]['value'];

const gameTypes = [
  { key: 'withBot', label: 'vs bot' },
  { key: 'betweenPlayers', label: 'player vs player' },
  { key: 'unclassified', label: 'type unknown' },
] as const;

const gameStartTypes = [
  { key: 'friend', label: 'With a friend' },
  { key: 'selectedBot', label: 'Bot by choice' },
  { key: 'quickPlay', label: 'Quick play vs player' },
  { key: 'quickPlayBot', label: 'Quick play with bot fallback' },
  { key: 'tournament', label: 'Tournament' },
  { key: 'unclassified', label: 'Start unknown' },
] as const;

const gameBreakdowns = [
  { value: 'opponent', label: 'Opponent' },
  { value: 'start', label: 'Started via' },
] as const;

const analysisStatuses = [
  { key: 'done', label: 'completed' },
  { key: 'running', label: 'in progress' },
  { key: 'failed', label: 'failed' },
] as const;

type GameType = (typeof gameTypes[number] | typeof gameStartTypes[number])['key'];
type AnalysisStatus = typeof analysisStatuses[number]['key'];
type GameBreakdown = typeof gameBreakdowns[number]['value'];
type GameCounts = Partial<Record<GameType, number>>;
type Day = { date: string; count: number; returned?: number; startedVia?: GameCounts } & GameCounts & Partial<Record<AnalysisStatus, number>>;

const charts = {
  games: {
    title: 'Completed games per day',
    hint: 'Moscow time (UTC+3)',
    unit: 'game',
  },
  players: {
    title: 'Players per day',
    hint: 'Players who finished a game, by Moscow date. Returning players also played on an earlier day. Guests are counted when a browser ID is available.',
    unit: 'player',
  },
  friendships: {
    title: 'New friendships per day',
    hint: 'Each accepted request counts once, even if the friends later remove each other. Moscow time (UTC+3).',
    unit: 'friendship',
  },
  puzzles: {
    title: 'Puzzles solved per day',
    hint: 'Recorded completions, including repeat solves. Moscow time (UTC+3).',
    unit: 'puzzle',
  },
  clock: {
    title: 'Chess clock opens per day',
    hint: 'Mobile and PWA. Offline opens count on the day the clock was opened, in Moscow time (UTC+3).',
    unit: 'open',
  },
  analyses: {
    title: 'Game analyses per day',
    hint: 'Each game counts once, on the day of its first analysis request. Colors show current status. Moscow time (UTC+3).',
    unit: 'analysis',
  },
} as const;

const axisDateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const fullDateFormat = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' });
const countFormat = new Intl.NumberFormat('en-GB');

function getSeriesCount(day: Day, type: GameType | AnalysisStatus, breakdown: GameBreakdown) {
  if (type === 'done' || type === 'running' || type === 'failed') return day[type] ?? 0;
  const counts = breakdown === 'start' ? day.startedVia : day;
  return counts?.[type] ?? (type === 'unclassified' ? day.count : 0);
}

function DailyChart({ days, unit, title, breakdown, onBreakdownChange }: {
  days: Day[];
  unit: typeof charts[keyof typeof charts]['unit'];
  title: string;
  breakdown: GameBreakdown;
  onBreakdownChange: (value: GameBreakdown) => void;
}) {
  const lastIndex = days.length - 1;
  const [selectedIndex, setSelectedIndex] = useState(lastIndex);
  const selectedDay = days[selectedIndex];
  const selectedDate = fullDateFormat.format(new Date(selectedDay.date));
  const selectedCount = countFormat.format(selectedDay.count);
  const plural = unit === 'analysis' ? 'analyses' : `${unit}s`;
  const countLabel = selectedDay.count === 1 ? unit : plural;
  const showGameBreakdown = unit === 'game';
  const showStack = showGameBreakdown || unit === 'analysis';
  const showReturning = unit === 'player';
  const selectedReturning = countFormat.format(selectedDay.returned ?? 0);
  const series = unit === 'analysis' ? analysisStatuses : breakdown === 'start' ? gameStartTypes : gameTypes;
  const selectedSeries = series.map(({ key, label }) => ({
    key,
    label,
    count: countFormat.format(getSeriesCount(selectedDay, key, breakdown)),
  }));
  const selectedDayLabel = [
    selectedDate,
    showReturning ? `${selectedCount} total players` : `${selectedCount} ${countLabel}`,
    ...(showReturning ? [`${selectedReturning} returning`] : []),
    ...(showStack ? selectedSeries.map(({ count, label }) => `${count} ${label}`) : []),
  ].join(', ');
  const peak = Math.max(...days.map(day => day.count));
  const tickCount = Math.min(4, Math.max(1, peak));
  const step = Math.max(1, Math.ceil(peak / tickCount));
  const ticks = Array.from({ length: tickCount + 1 }, (_, index) => (tickCount - index) * step);
  const dateTicks = [0, 0.25, 0.5, 0.75, 1].map(fraction => days[Math.round(lastIndex * fraction)].date);

  function selectPointerDay(event: PointerEvent<HTMLDivElement>) {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    const index = Math.floor((event.clientX - left) / width * days.length);
    setSelectedIndex(Math.max(0, Math.min(lastIndex, index)));
  }

  function stepSelectedDay(step: number) {
    setSelectedIndex(index => Math.max(0, Math.min(lastIndex, index + step)));
  }

  function selectKeyboardDay(event: KeyboardEvent<HTMLDivElement>) {
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowDown':
        stepSelectedDay(-1);
        break;
      case 'ArrowRight':
      case 'ArrowUp':
        stepSelectedDay(1);
        break;
      case 'Home':
        setSelectedIndex(0);
        break;
      case 'End':
        setSelectedIndex(lastIndex);
        break;
      default:
        return;
    }
    event.preventDefault();
  }

  return (
    <>
      {(showStack || unit === 'open' || unit === 'friendship') && (
        <div className="games-chart-period-total">
          <p className="games-chart-value">
            <strong>{countFormat.format(days.reduce((total, day) => total + day.count, 0))}</strong>
            <span>Total {plural} in period</span>
          </p>
          {showGameBreakdown && <div className="games-chart-periods" role="group" aria-label="Game breakdown">
            {gameBreakdowns.map(({ value, label }) => (
              <button type="button" className={`tab${breakdown === value ? ' active' : ''}`} key={value}
                aria-pressed={breakdown === value} onClick={() => onBreakdownChange(value)}>
                {label}
              </button>
            ))}
          </div>}
        </div>
      )}
      <div className="games-chart-selection">
        <p className="games-chart-value" aria-live="polite">
          <time dateTime={selectedDay.date}>{selectedDate}</time>
          {showReturning ? (
            <>
              <span className="daily-player-total"><strong>{selectedCount}</strong> all players</span>
              <span className="daily-player-returning"><strong>{selectedReturning}</strong> returning</span>
            </>
          ) : <span><strong>{selectedCount}</strong> {countLabel}</span>}
        </p>
        <div className="games-chart-step" role="group" aria-label="Select day">
          <button type="button" className="btn" aria-label="Previous day" disabled={selectedIndex === 0} onClick={() => stepSelectedDay(-1)}>‹</button>
          <button type="button" className="btn" aria-label="Next day" disabled={selectedIndex === lastIndex} onClick={() => stepSelectedDay(1)}>›</button>
        </div>
      </div>
      {showStack && (
        <p className="games-chart-value daily-game-breakdown">
          {selectedSeries.map(({ key, label, count }) => (
            <span className="daily-game-count" data-game-type={key} key={key}><strong>{count}</strong> {label}</span>
          ))}
        </p>
      )}
      <div className="games-chart">
        <div className="games-chart-counts" aria-hidden="true">
          {ticks.map(tick => <span key={tick}>{countFormat.format(tick)}</span>)}
        </div>
        <div
          className="games-chart-plot"
          role="slider"
          tabIndex={0}
          aria-label={`Day on the chart for ${title.toLowerCase()}`}
          aria-valuemin={1}
          aria-valuemax={days.length}
          aria-valuenow={selectedIndex + 1}
          aria-valuetext={selectedDayLabel}
          onPointerMove={event => { if (event.pointerType === 'mouse') selectPointerDay(event); }}
          onPointerDown={selectPointerDay}
          onKeyDown={selectKeyboardDay}
        >
          <div className="games-chart-grid" aria-hidden="true">
            {ticks.map(tick => <span key={tick} />)}
          </div>
          {days.map((day, index) => (
            <div className={`games-chart-day${index === selectedIndex ? ' selected' : ''}`} key={day.date} aria-hidden="true">
              {showStack ? (
                <div className="daily-game-stack">
                  {series.map(({ key }) => (
                    <span data-game-type={key} key={key} style={{ height: `${getSeriesCount(day, key, breakdown) / ticks[0] * 100}%` }} />
                  ))}
                </div>
              ) : (
                <>
                  <span className="daily-total-bar" style={{ height: `${day.count / ticks[0] * 100}%` }} />
                  {showReturning && (
                    <span className="daily-returning-bar" style={{ height: `${(day.returned ?? 0) / ticks[0] * 100}%` }} />
                  )}
                </>
              )}
            </div>
          ))}
        </div>
        <div className="games-chart-dates" aria-hidden="true">
          {dateTicks.map(date => <time dateTime={date} key={date}>{axisDateFormat.format(new Date(date))}</time>)}
        </div>
      </div>
    </>
  );
}

export function DailyChartSection({ refreshKey, kind }: { refreshKey: number; kind: keyof typeof charts }) {
  const { title, hint, unit } = charts[kind];
  const headingId = `${kind}-chart-heading`;
  const [period, setPeriod] = useState<Period>('month');
  const [breakdown, setBreakdown] = useState<GameBreakdown>('opponent');
  const [days, setDays] = useState<Day[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setDays(null);
    setError(null);
    void adminRequest<{ success: true; days: Day[] }>(`/admin/stats/${kind}/daily?period=${period}`, { signal: controller.signal })
      .then(response => { if (!controller.signal.aborted) setDays(response.days); })
      .catch(err => { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'Request failed'); });
    return () => controller.abort();
  }, [kind, period, refreshKey]);

  return (
    <section className="users-section" aria-labelledby={headingId}>
      <div className="users-toolbar">
        <div>
          <h3 id={headingId}>{title}</h3>
          <p className="hint">{hint}</p>
        </div>
        <div className="games-chart-periods" role="group" aria-label="Chart period">
          {periods.map(({ value, label }) => (
            <button type="button" className={`tab${period === value ? ' active' : ''}`} key={value}
              aria-pressed={period === value} onClick={() => setPeriod(value)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      {error ? <div className="error-box" role="alert">Could not load daily {kind}. {error}</div>
        : !days ? <p className="empty" role="status">Loading daily {kind}...</p>
        : days.length === 0 ? <p className="empty">No daily data for this period</p>
        : <DailyChart days={days} unit={unit} title={title} breakdown={breakdown} onBreakdownChange={setBreakdown} />}
    </section>
  );
}
