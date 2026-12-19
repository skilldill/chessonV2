import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { GameStats, PuzzleStats } from "./profileData";

const DAY = 86_400_000;

type Props = {
  today: string;
  games: GameStats;
  puzzles: PuzzleStats;
  selected: string | null;
  onSelect: (date: string | null) => void;
};

export function Activity({ today, games, puzzles, selected, onSelect }: Props) {
  const { t, i18n } = useTranslation();
  const [training, setTraining] = useState(false);
  const [puzzleDay, selectPuzzle] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [offset, setOffset] = useState(0);
  const [width, setWidth] = useState(0);
  const grid = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(grid.current!);
    return () => observer.disconnect();
  }, []);

  const locale = i18n.language;
  const { dates, padding, weeks } = useMemo(() => {
    const end = Date.parse(today);
    const start = end - 364 * DAY;
    const padding = (new Date(start).getUTCDay() + 6) % 7;
    const weeks = Math.ceil((padding + 365) / 7);
    const dates = Array.from({ length: 365 }, (_, i) => new Date(start + i * DAY).toISOString().slice(0, 10));
    return { dates, padding, weeks };
  }, [today]);
  const columns = width >= 702 ? weeks : width >= 505 ? 26 : width >= 280 ? 13 : 10;
  const back = Math.min(offset, weeks - columns);
  const start = (weeks - columns - back) * 7 - padding;
  const end = Math.min(364, start + columns * 7 - 1);
  const first = Math.max(start, 0);
  const visible = dates.slice(first, end + 1);
  const active = training ? puzzleDay : selected;
  const inspected = hover || active || dates[end];
  const entry = active && visible.includes(active) ? active : dates[end];
  const count = (key: string) => training ? puzzles.activity[key]?.total ?? 0 : games.activity[key] ?? 0;
  const shortDate = useMemo(() => new Intl.DateTimeFormat(locale, {
    day: "numeric", month: "short", timeZone: "UTC",
  }), [locale]);
  const dateLabel = (key: string) => shortDate.format(Date.parse(key));
  const detail = (key: string) => dateLabel(key) + " · " + t(training ? "profile.solved" : "profile.gameCount", { count: count(key) });
  function page(value: number) {
    setOffset(value);
    setHover(null);
    selectPuzzle(null);
    onSelect(null);
  }
  return (
    <section className="pf-panel pf-calendar">
      <div className="pf-between">
        <h2>{t("profile.activity")}</h2>
        <div className="pf-toggle" role="group" aria-label={t("profile.activity")}>
          {[false, true].map(value => (
            <button type="button" key={String(value)} aria-pressed={training === value}
              onClick={() => { setTraining(value); page(back); }}>
              {t(value ? "profile.puzzles" : "profile.games")}
            </button>
          ))}
        </div>
      </div>
      <div className="pf-range">
        {columns < weeks && <button aria-label={t("profile.earlier")} disabled={back === weeks - columns}
          onClick={() => page(Math.min(weeks - columns, back + columns))}>‹</button>}
        <span>{dateLabel(dates[first])}{dates[first].slice(0, 4) !== dates[end].slice(0, 4) && " " + dates[first].slice(0, 4)} — {dateLabel(dates[end])} {dates[end].slice(0, 4)}</span>
        {columns < weeks && <button aria-label={t("profile.later")} disabled={back === 0}
          onClick={() => page(Math.max(0, back - columns))}>›</button>}
      </div>
      <div className="pf-grid" ref={grid} style={{gridTemplateColumns: `22px repeat(${columns}, minmax(0, 1fr))`}}>
        {[0, 2, 4, 6].map(day => (
          <span key={day} style={{gridColumn: 1, gridRow: 2 + day}}>
            {new Date(Date.UTC(2024, 0, 1 + day)).toLocaleDateString(locale, {weekday: "short", timeZone: "UTC"})}
          </span>
        ))}
        {visible.map((key, i) => {
          const index = first + i - start;
          const col = Math.floor(index / 7);
          return key.endsWith("-01") && col < columns - 1 ? (
            <span key={key} style={{gridColumn: col + 2, gridRow: 1}}>
              {new Date(key).toLocaleDateString(locale, {month: "short", timeZone: "UTC"}).replace(".", "")}
            </span>
          ) : null;
        })}
        {visible.map((key, i) => {
          const index = first + i - start;
          return (
            <button key={key} className="pf-day" data-level={Math.min(count(key), 4)} aria-pressed={active === key}
              tabIndex={entry === key ? 0 : -1}
              onKeyDown={event => {
                const moves: Record<string, number> = { ArrowRight: 7, ArrowLeft: -7, ArrowUp: -1, ArrowDown: 1 };
                const by = moves[event.key];
                if (!by) return;
                event.preventDefault();
                grid.current?.querySelectorAll<HTMLButtonElement>(".pf-day")[i + by]?.focus();
              }}
              aria-label={detail(key)} aria-current={key === today ? "date" : undefined}
              style={{gridColumn: 2 + Math.floor(index / 7), gridRow: 2 + index % 7}}
              onMouseEnter={() => setHover(key)} onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(key)} onBlur={() => setHover(null)}
              onClick={() => { setHover(null); (training ? selectPuzzle : onSelect)(active === key ? null : key); }} />
          );
        })}
      </div>
      <div className="pf-between pf-caption">
        <span aria-live="polite">{detail(inspected)}{training && count(inspected) > 0 && " · " + t("profile.cleanCount", {count: puzzles.activity[inspected].clean})}</span>
        <div className="pf-legend">0 {[0,1,2,3,4].map(level => <i key={level} data-level={level} />)} 4+</div>
      </div>
    </section>
  );
}
