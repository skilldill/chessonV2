import { useEffect, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { adminRequest } from './api';

const periods = [
  { value: 'month', label: 'Month' },
  { value: 'quarter', label: 'Quarter' },
  { value: 'year', label: 'Year' },
] as const;

type Period = typeof periods[number]['value'];
type Day = { date: string; count: number };

const axisDateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const fullDateFormat = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' });
const countFormat = new Intl.NumberFormat('en-GB');

function GamesChart({ days }: { days: Day[] }) {
  const lastIndex = days.length - 1;
  const [selectedIndex, setSelectedIndex] = useState(lastIndex);
  const selectedDay = days[selectedIndex];
  const selectedDate = fullDateFormat.format(new Date(selectedDay.date));
  const selectedCount = countFormat.format(selectedDay.count);
  const gameLabel = selectedDay.count === 1 ? 'game' : 'games';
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
      <div className="games-chart-selection">
        <p className="games-chart-value" aria-live="polite">
          <time dateTime={selectedDay.date}>{selectedDate}</time>
          <span><strong>{selectedCount}</strong> {gameLabel}</span>
        </p>
        <div className="games-chart-step" role="group" aria-label="Select day">
          <button type="button" className="btn" aria-label="Previous day" disabled={selectedIndex === 0} onClick={() => stepSelectedDay(-1)}>‹</button>
          <button type="button" className="btn" aria-label="Next day" disabled={selectedIndex === lastIndex} onClick={() => stepSelectedDay(1)}>›</button>
        </div>
      </div>
      <div className="games-chart">
        <div className="games-chart-counts" aria-hidden="true">
          {ticks.map(tick => <span key={tick}>{countFormat.format(tick)}</span>)}
        </div>
        <div
          className="games-chart-plot"
          role="slider"
          tabIndex={0}
          aria-label="Day on the completed games chart"
          aria-valuemin={1}
          aria-valuemax={days.length}
          aria-valuenow={selectedIndex + 1}
          aria-valuetext={`${selectedDate}, ${selectedCount} ${gameLabel}`}
          onPointerMove={event => { if (event.pointerType === 'mouse') selectPointerDay(event); }}
          onPointerDown={selectPointerDay}
          onKeyDown={selectKeyboardDay}
        >
          <div className="games-chart-grid" aria-hidden="true">
            {ticks.map(tick => <span key={tick} />)}
          </div>
          {days.map((day, index) => (
            <div className={`games-chart-day${index === selectedIndex ? ' selected' : ''}`} key={day.date} aria-hidden="true">
              <span style={{ height: `${day.count / ticks[0] * 100}%` }} />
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

export function GamesChartSection({ refreshKey }: { refreshKey: number }) {
  const [period, setPeriod] = useState<Period>('month');
  const [days, setDays] = useState<Day[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setDays(null);
    setError(null);
    void adminRequest<{ success: true; days: Day[] }>(`/admin/stats/games/daily?period=${period}`, { signal: controller.signal })
      .then(response => { if (!controller.signal.aborted) setDays(response.days); })
      .catch(err => { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'Request failed'); });
    return () => controller.abort();
  }, [period, refreshKey]);

  return (
    <section className="users-section" aria-labelledby="games-chart-heading">
      <div className="users-toolbar">
        <div>
          <h3 id="games-chart-heading">Completed games per day</h3>
          <p className="hint">Moscow time (UTC+3)</p>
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
      {error ? <div className="error-box" role="alert">Could not load daily games. {error}</div>
        : !days ? <p className="empty" role="status">Loading daily games...</p>
        : days.length === 0 ? <p className="empty">No daily data for this period</p>
        : <GamesChart days={days} />}
    </section>
  );
}
