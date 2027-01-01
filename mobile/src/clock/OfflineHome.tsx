import { useTranslation } from 'react-i18next';
import '../styles/winter.css';
import './offline-home.css';

export function ClockIcon() {
  return (
    <svg aria-hidden="true" width="30" height="30" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <rect x="2" y="9" width="28" height="17" rx="4" />
      <path d="M7 5h5m8 0h5M9.5 5v4m13-4v4" />
      <circle cx="9.5" cy="17.5" r="5" /><circle cx="22.5" cy="17.5" r="5" />
      <path d="M9.5 15v2.5l1.5 1m11.5-3.5v2.5l-1.5 1" />
    </svg>
  );
}

export function OfflineHome() {
  const { t } = useTranslation();
  return (
    <div className="offline-home">
      <div className="offline-top">
        <div>
          <img src="/chesson-logo.svg" width="117" height="24" alt="ChessOn.Me" />
          <span>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M3 3l18 18M2 9a16 16 0 0 1 4-2.5M10 5a16 16 0 0 1 12 4M5 13a11 11 0 0 1 5-2.5M9 17a5 5 0 0 1 6 0M12 20v.2" />
            </svg>
            {t('clock.offlineMode')}
          </span>
        </div>
      </div>
      <div className="offline-content">
        <p role="status">{t('clock.noNetwork')}</p>
        <button type="button" className="winter-card" data-tone="purple" onClick={() => location.assign('/clock/')}>
          <span className="winter-card-icon"><ClockIcon /></span>
          <span>
            <strong>{t('clock.title')}</strong>
            <span className="offline-description">{t('clock.description')}</span>
            <span className="winter-card-badge">{t('clock.open')}</span>
          </span>
          <svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 12h16m-7-7 7 7-7 7" />
          </svg>
        </button>
      </div>
    </div>
  );
}
