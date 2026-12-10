import { useEffect, useState } from 'react';
import { adminRequest } from './api';

type Week = { week: string; players: number; returned: number };

const weekFormat = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' });
const axisDateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const percentFormat = new Intl.NumberFormat('en-GB', { style: 'percent', maximumFractionDigits: 1 });
const countFormat = new Intl.NumberFormat('en-GB');
const ticks = [100, 75, 50, 25, 0];

function formatWeek(date: string) {
  const start = new Date(date);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 6);
  return weekFormat.formatRange(start, end);
}

function RetentionChart({ weeks }: { weeks: Week[] }) {
  const [selectedIndex, setSelectedIndex] = useState(() =>
    weeks.reduce((last, week, index) => week.players > 0 ? index : last, 0)
  );
  const selected = weeks[selectedIndex];
  const dateTicks = [0, 0.25, 0.5, 0.75, 1]
    .map(fraction => weeks[Math.round((weeks.length - 1) * fraction)].week);

  return (
    <>
      <p className="games-chart-value retention-chart-value" aria-live="polite">
        <span>{formatWeek(selected.week)}</span>
        {selected.players > 0 ? (
          <>
            <strong>{percentFormat.format(selected.returned / selected.players)}</strong>
            <span>{countFormat.format(selected.returned)} of {countFormat.format(selected.players)} returned</span>
          </>
        ) : <span>No new players</span>}
      </p>
      <div className="games-chart">
        <div className="games-chart-counts" aria-hidden="true">
          {ticks.map(tick => <span key={tick}>{tick}%</span>)}
        </div>
        <div className="games-chart-plot" role="group" aria-label="Retention by week of first game">
          <div className="games-chart-grid" aria-hidden="true">
            {ticks.map(tick => <span key={tick} />)}
          </div>
          {weeks.map(({ week, players, returned }, index) => {
            const rate = players > 0 ? returned / players : 0;
            return (
              <button
                type="button"
                className={`games-chart-day retention-chart-week${index === selectedIndex ? ' selected' : ''}`}
                key={week}
                aria-pressed={index === selectedIndex}
                aria-label={`${formatWeek(week)}, ${players > 0 ? `${percentFormat.format(rate)}, ${returned} of ${players} returned` : 'no new players'}`}
                onClick={() => setSelectedIndex(index)}
                onPointerEnter={event => { if (event.pointerType === 'mouse') setSelectedIndex(index); }}
              >
                {players > 0 && <span aria-hidden="true" style={{ height: `${rate * 100}%` }} />}
              </button>
            );
          })}
        </div>
        <div className="games-chart-dates" aria-hidden="true">
          {dateTicks.map(date => <time dateTime={date} key={date}>{axisDateFormat.format(new Date(date))}</time>)}
        </div>
      </div>
    </>
  );
}

export function RetentionChartSection({ refreshKey }: { refreshKey: number }) {
  const [weeks, setWeeks] = useState<Week[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setWeeks(null);
    setError(null);
    void adminRequest<{ success: true; weeks: Week[] }>('/admin/stats/retention', { signal: controller.signal })
      .then(response => { if (!controller.signal.aborted) setWeeks(response.weeks); })
      .catch(err => { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'Request failed'); });
    return () => controller.abort();
  }, [refreshKey]);

  return (
    <section className="users-section" aria-labelledby="retention-chart-heading">
      <div className="users-toolbar">
        <div>
          <h3 id="retention-chart-heading">7-day player retention</h3>
          <p className="hint">Share of new players who finished another game on days 1–7 after their first. Weeks start Monday, Moscow time.</p>
        </div>
      </div>
      {error ? <div className="error-box" role="alert">Could not load player retention. {error}</div>
        : !weeks ? <p className="empty" role="status">Loading player retention...</p>
        : !weeks.some(week => week.players > 0) ? <p className="empty">No new players with a full 7-day observation window yet</p>
        : <RetentionChart weeks={weeks} />}
    </section>
  );
}
