import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Control, Settings } from './clock';

const presets = [
  [1, 0, 'bullet'], [2, 1, 'bullet'], [3, 0, 'blitz'],
  [3, 2, 'blitz'], [5, 0, 'blitz'], [5, 3, 'blitz'],
  [10, 0, 'rapid'], [10, 5, 'rapid'], [15, 10, 'rapid'],
  [30, 0, 'classical'], [30, 20, 'classical'], [60, 30, 'classical'],
] as const;
const tabs = ['popular', 'together', 'separate'] as const;
type Tab = typeof tabs[number];

function Fields({ title, value, change }: {
  title: string; value: Control; change: (value: Control) => void;
}) {
  const { t } = useTranslation();
  const minutes = Math.floor(value.seconds / 60);
  const seconds = value.seconds % 60;
  const field = (label: string, selected: number, max: number, set: (n: number) => void) => (
    <label>{t('clock.' + label)}
      <select value={selected} onChange={event => set(Number(event.target.value))}>
        {Array.from({ length: max + 1 }, (_, n) => <option key={n} value={n}>{n}</option>)}
      </select>
    </label>
  );
  return <fieldset>
    <legend>{title}</legend>
    {field('minutes', minutes, 180, n => change({ ...value, seconds: n * 60 + seconds }))}
    {field('seconds', seconds, 59, n => change({ ...value, seconds: minutes * 60 + n }))}
    {field('increment', value.increment, 120, increment => change({ ...value, increment }))}
  </fieldset>;
}

export function SettingsSheet({ settings, started, close, apply }: {
  settings: Settings; started: boolean; close: () => void; apply: (next: Settings) => void;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDialogElement>(null);
  const [separate, setSeparate] = useState(settings);
  const [both, setBoth] = useState(settings.white);
  const [preset, setPreset] = useState<Control | null>(() =>
    presets.some(([m, s]) => m * 60 === both.seconds && s === both.increment) ? both : null);
  const [tab, setTab] = useState<Tab>(() =>
    both.seconds !== settings.black.seconds || both.increment !== settings.black.increment
      ? 'separate' : preset ? 'popular' : 'together');
  const shared = tab === 'popular' ? preset : both;
  const next = tab === 'separate' ? separate : shared && { white: shared, black: shared };
  const invalid = next && (!next.white.seconds || !next.black.seconds);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return <dialog ref={ref} aria-labelledby="settings-title" onCancel={close}
    onClick={event => { if (event.target === event.currentTarget) close(); }}>
    <div className="sheet">
      <header>
        <h1 id="settings-title">{t('clock.settings')}</h1>
        <button aria-label={t('common.close')} onClick={close}>×</button>
      </header>
      <div className="tabs">
        {tabs.map(name => <button key={name} aria-pressed={name === tab}
          onClick={() => setTab(name)}>{t('clock.' + name)}</button>)}
      </div>
      <div className="options">
        {tab === 'popular' && <>
          <p>{t('clock.legend')}</p>
          <div className="presets">
            {presets.map(([minutes, increment, label]) => (
              <button key={minutes + '+' + increment}
                aria-pressed={preset?.seconds === minutes * 60 && preset.increment === increment}
                onClick={() => setPreset({ seconds: minutes * 60, increment })}>
                {minutes} + {increment}<small>{t('clock.' + label)}</small>
              </button>
            ))}
          </div>
        </>}
        {tab === 'together' && <Fields title={t('clock.both')} value={both} change={setBoth} />}
        {tab === 'separate' && (['white', 'black'] as const).map(color => (
          <Fields key={color} title={t('clock.' + color)} value={separate[color]}
            change={control => setSeparate({ ...separate, [color]: control })} />
        ))}
        {invalid && <p role="alert">{t('clock.invalid')}</p>}
      </div>
      <button className="primary" disabled={!next || !!invalid} onClick={() => next && apply(next)}>
        {t(started ? 'clock.restart' : 'clock.apply')}
      </button>
    </div>
  </dialog>;
}
