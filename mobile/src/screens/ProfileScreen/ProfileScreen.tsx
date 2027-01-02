import { preloadPieces } from "../../utils/pieceSets";
import { AppTopBar } from "../../components/AppTopBar/AppTopBar";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { MEM_AVATARS } from "../../constants/avatars";
import { CHESSBOARD_THEMES } from "../../components/ChessBoardConfigs/ChessBoardConfigs";
import { useProfile } from "../../hooks/useProfile";
import { Activity } from "./Activity";
import { Overview, Outcomes, Training } from "./Statistics";
import { dayRange, useDuration, useAccountData, useProfileStats, type GamePage, type TournamentPage, type Opponent } from "./profileData";
import "./profile.css";

function Status({ failed, retry }: { failed?: boolean; retry: () => void }) {
  const { t } = useTranslation();
  return <div className="pf-empty" role="status">
    {failed ? <>{t("profile.failed")} <button className="pf-action" onClick={retry}>{t("puzzles.retry")}</button></>
      : t("profile.loading")}
  </div>;
}

function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return <dialog ref={dialog} className="pf-modal" aria-label={title} onCancel={close}
    onClick={event => { if (event.target === dialog.current) close(); }}>
    <div className="pf-panel">
      <div className="pf-between">
        <h2>{title}</h2>
        <button className="pf-icon" aria-label={t("common.close")} onClick={close}>×</button>
      </div>
      {children}
    </div>
  </dialog>;
}

function ProfileMenu({ profile, onSettings }: { profile: ReturnType<typeof useProfile>; onSettings: () => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function closeOutside(event: Event) {
      if (!menu.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    }
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return <div ref={menu} className="pf-menu">
    <button ref={trigger} className="pf-menu-trigger" type="button" disabled={!profile.name}
      aria-label={t("profile.menu")} aria-expanded={open} aria-controls={open ? "profile-actions" : undefined}
      onClick={() => { setOpen(!open); setFailed(false); }}>
      <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/>
      </svg>
    </button>
    {open && <div id="profile-actions" className="pf-menu-actions">
      <button type="button" disabled={profile.saving}
        onClick={() => { setOpen(false); trigger.current?.focus(); onSettings(); }}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M3 7h3m5 0h10M3 17h10m5 0h3"/><circle cx="8.5" cy="7" r="2.5"/><circle cx="15.5" cy="17" r="2.5"/>
        </svg>{t("profile.settings")}
      </button>
      <button type="button" className="pf-sign-out" disabled={profile.saving}
        onClick={async () => setFailed(!await profile.logout())}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M10 4H4v16h6m-1-8h12m-5-5 5 5-5 5"/>
        </svg>{t("profile.signOut")}
      </button>
      {failed && <p role="alert" className="pf-loss">{t("profile.signOutError")}</p>}
    </div>}
  </div>;
}

function Settings({ profile, close }: { profile: ReturnType<typeof useProfile>; close: () => void }) {
  const { t, i18n } = useTranslation();
  const [language, setLanguage] = useState(i18n.language.startsWith("en") ? "en" : "ru");
  const [avatar, setAvatar] = useState(profile.avatarIndex);
  const [theme, setTheme] = useState(profile.chessboardTheme);
  const [name, setName] = useState(profile.name);
  const [failed, setFailed] = useState(false);
  return <Modal title={t("profile.settings")} close={close}>
    <form onSubmit={async event => {
      event.preventDefault();
      if (await profile.saveProfile(avatar, theme, name.trim())) {
        await i18n.changeLanguage(language);
        close();
      } else setFailed(true);
    }}>
      <label>{t("profile.displayName")}
        <input value={name} onChange={event => setName(event.target.value)} maxLength={50} required />
      </label>
      <fieldset>
        <legend>{t("language.label")}</legend>
        <div className="pf-themes">
          {["ru", "en"].map(code => <button key={code} type="button" aria-pressed={language === code}
            onClick={() => setLanguage(code)}>{code === "ru" ? "Русский" : "English"}</button>)}
        </div>
      </fieldset>
      <fieldset>
        <legend>{t("profile.chooseAvatar")}</legend>
        <div className="pf-avatars">
          {MEM_AVATARS.map((src, index) => <button key={src} type="button" aria-pressed={avatar === index}
            onClick={() => setAvatar(index)}><img src={src} alt={t("profile.avatar", {number: index + 1})} /></button>)}
        </div>
      </fieldset>
      <fieldset>
        <legend>{t("profile.chessboardTheme")}</legend>
        <div className="pf-themes">
          {Object.entries(CHESSBOARD_THEMES).map(([key, config]) => (
            <button type="button" key={key} aria-pressed={key === theme} onClick={() => { preloadPieces(key); setTheme(key); }}>
              <span>{[0,1,1,0].map((dark, i) => <i key={i} className={dark ? config.darkSquareClassName : config.lightSquareClassName} />)}</span>
              {t("profile." + key + "Theme", {defaultValue: key})}
            </button>
          ))}
        </div>
      </fieldset>
      {failed && <div role="alert" className="pf-loss">{t("profile.saveError")}</div>}
      <button className="pf-primary" disabled={profile.saving || !name.trim()}>
        {t(profile.saving ? "common.saving" : "common.save")}
      </button>
    </form>
  </Modal>;
}

function Pager({ page, pages, change }: { page: number; pages: number; change: (page: number) => void }) {
  const { t } = useTranslation();
  if (pages <= 1) return null;
  return <div className="pf-range pf-pages">
    <button disabled={page <= 1} aria-label={t("profile.prev")} onClick={() => change(page - 1)}>‹</button>
    <span>{page} / {pages}</span>
    <button disabled={page >= pages} aria-label={t("profile.next")} onClick={() => change(page + 1)}>›</button>
  </div>;
}

function Tournaments() {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const [page, change] = useState(1);
  const request = useAccountData<TournamentPage>("my-tournaments?limit=8&page=" + page);
  const data = request.data;
  return <>
    <button className="pf-action" onClick={() => setOpen(true)}>
      {t("profile.tournaments")} {data?.pagination.total} ›
    </button>
    {open && <Modal title={t("profile.tournaments")} close={() => setOpen(false)}>
      {!data ? <Status {...request} /> : <>
        {!data.tournaments.length && <p className="pf-empty">{t("profile.noTournaments")}</p>}
        {data.tournaments.map(item => <Link className="pf-game" key={item.id} to={"/tournaments/" + item.id}>
          <div className="pf-player"><b>{item.title}</b><small>
            {new Date(item.playedAt).toLocaleDateString(i18n.language)} · {t("profile.rounds", {count: item.roundsCount})}
          </small></div> →
        </Link>)}
        <Pager page={page} pages={data.pagination.totalPages} change={change} />
      </>}
    </Modal>}
  </>;
}

function History({ mode, day, clear }: { mode: Opponent; day: string | null; clear: () => void }) {
  const { t, i18n } = useTranslation();
  const [page, change] = useState(1);
  const duration = useDuration();
  const request = useAccountData<GamePage>(`my-games?opponent=${mode}&page=${page}&limit=5` + dayRange(day));
  const data = request.data;
  return <section className="pf-panel pf-history">
    <div className="pf-between">
      <h2>{day ? new Date(day + "T12:00:00").toLocaleDateString(i18n.language, {dateStyle:"long"})
        : t(page === 1 ? "profile.latest" : "profile.history")}</h2>
      {day && <button className="pf-action" onClick={clear}>{t("profile.reset")}</button>}
    </div>
    {!data ? <Status {...request} /> : <>
      {!data.games.length && <p className="pf-empty">{t(day ? "profile.emptyDay" : "profile.emptyGames")}</p>}
      {data.games.map(game => {
        const result = game.result.userResult;
        const name = game.opponent.userName;
        const date = new Date(game.endedAt).toLocaleString(i18n.language, {
          day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
          year: new Date(game.endedAt).getFullYear() === new Date().getFullYear() ? undefined : "numeric",
        });
        const elapsed = Date.parse(game.endedAt) - Date.parse(game.startedAt);
        return <details key={game.id} className="pf-match">
          <summary className="pf-game">
            <img alt="" src={MEM_AVATARS[Number(game.opponent.avatar)] ?? MEM_AVATARS[0]} />
            <span className="pf-player">
              <b title={name}>{name} <span aria-hidden="true" className="pf-caret">⌄</span></b>
              <small>{date}{game.timeControl && " · " + game.timeControl}</small>
            </span>
            <span className="pf-outcome">
              <b className={"pf-" + result}>{t("profile." + result)}</b>
              <small>{t("profile." + game.userColor)}</small>
            </span>
            {game.canAnalyze && <Link className="pf-review" to={"/analyze/" + encodeURIComponent(game.roomId)}
              title={t("profile.analyze")} aria-label={t("profile.analyze") + " · " + name + " · " + date}>↗</Link>}
          </summary>
          <div className="pf-details">
            <span>{t("profile.finish." + game.finish, {defaultValue: t("profile." + result)})}</span>
            <span>{t("profile.plies", {count: game.moveCount})}</span>
            {elapsed > 0 && <span>{duration(elapsed)}</span>}
            {game.canAnalyze && <Link className="pf-action" to={"/analyze/" + encodeURIComponent(game.roomId)}>
              {t("profile.analyze")} →
            </Link>}
          </div>
        </details>;
      })}
      <Pager page={page} pages={data.pagination.totalPages} change={change} />
    </>}
  </section>;
}

export default function ProfileScreen() {
  const { t, i18n } = useTranslation();
  const profile = useProfile();
  const request = useProfileStats();
  const [mode, setMode] = useState<Opponent>("all");
  const [day, select] = useState<string | null>(null);
  const [editing, edit] = useState(false);
  const data = request.data;
  return <main className="pf-screen h-dvh overflow-y-auto">
    <div className="relative h-14"><AppTopBar /></div>
    <div className="pf-layout">
      <nav className="pf-between">
        <div className="-ml-2 flex items-center gap-1 text-[26px] sm:text-4xl">
          <Link to="/main" aria-label={t("puzzles.goHome")} title={t("puzzles.goHome")}
            className="grid size-11 shrink-0 place-items-center rounded-xl transition-colors hover:bg-white/10 focus-visible:outline-2">
            <svg aria-hidden="true" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M16 4 8 12l8 8" />
            </svg>
          </Link>
          <h1>{t("profile.title")}</h1>
        </div>

        <ProfileMenu profile={profile} onSettings={() => edit(true)} />
      </nav>
      {profile.name && <header className="pf-between">
        <div className="pf-user">
          <button className="pf-avatar" onClick={() => edit(true)} aria-label={t("profile.chooseAvatar")}>
            <img src={MEM_AVATARS[profile.avatarIndex] ?? MEM_AVATARS[0]} alt="" />
          </button>
          <div>
            <h1>{profile.name}</h1>
            {profile.joined && <p>{t("profile.since", { date: new Date(profile.joined).toLocaleDateString(i18n.language, {dateStyle: "long"}) })}</p>}
            <div className="pf-meta">
              {data && <span>{t("profile.lifetime", {count: data.total})}</span>}
              <Tournaments />
            </div>
          </div>
        </div>
        <div className="pf-toggle" role="group" aria-label={t("profile.opponent")}>
          {(["all","human","bot"] as const).map(key =>
            <button key={key} aria-pressed={key === mode} onClick={() => setMode(key)}>{t("profile." + key)}</button>)}
        </div>
      </header>}
      {!data ? <Status {...request} /> : <>
        <Overview games={data.games[mode]} />
        <Activity today={data.today} games={data.games[mode]} puzzles={data.puzzles} selected={day} onSelect={select} />
        <div className="pf-columns">
          <History key={mode + day} mode={mode} day={day} clear={() => select(null)} />
          <Outcomes games={data.games[mode]} />
        </div>
        <Training puzzles={data.puzzles} />
      </>}
    </div>
    {editing && profile.name && <Settings profile={profile} close={() => edit(false)} />}
  </main>;
}
