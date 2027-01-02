import { useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useHistory, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { MEM_AVATARS } from "../constants/avatars";
import { ProfileContext } from "../hooks/useUserAppearancePreload";
import { answerInvite, friendsApi, inviteFriend, type Directory, type Kind, type Notice, type Person, type Settings } from "./api";
import "./friends.css";

export function FriendsIcon() {
  return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="9" cy="8" r="3.5" />
    <path d="M2 20v-1a7 5 0 0 1 14 0v1M16 5a3 3 0 0 1 0 6m2 3q4 1 4 5" />
  </svg>;
}

export function FriendsButton() {
  const { t } = useTranslation();
  const { pathname, key } = useLocation();
  const [count, setCount] = useState<number>();
  const homeKey = ["/main", "/create-room"].includes(pathname) ? key || pathname : "";
  useEffect(() => {
    if (!homeKey) return;
    const controller = new AbortController();
    friendsApi<{ online: number }>("?summary=1", undefined, controller.signal)
      .then(data => setCount(data.online)).catch(() => { if (!controller.signal.aborted) setCount(undefined); });
    return () => controller.abort();
  }, [homeKey]);
  return <Link to="/friends" className="friends-button" title={t("friends.title")}
      aria-label={t("friends.title") + (homeKey && count !== undefined ? " · " + t("friends.count", { count }) : "")}>
    <FriendsIcon />
    {homeKey && count !== undefined && <span>{count}</span>}
  </Link>;
}

export function Identity({ person }: { person: Person }) {
  const { t } = useTranslation();
  return <div className="friend-id">
    <div className="friend-avatar"><img src={MEM_AVATARS[Number(person.avatar)] || MEM_AVATARS[0]} alt="" />
      {person.online && <i aria-label={t("friends.online")} />}</div>
    <div><b>{person.name}</b>
      <small>{person.login && "@" + person.login}{person.online && <em> {t("friends.online")}</em>}</small>
    </div>
  </div>;
}

type ShareProps = {
  kind: Kind; target?: string; settings?: Settings; prepare?: () => Promise<string>;
  compact?: boolean; label?: string;
};

export function ShareWithFriend(props: ShareProps) {
  const { t } = useTranslation();
  const signedIn = useContext(ProfileContext).name;
  const [open, setOpen] = useState(false);
  if (!signedIn) return null;
  const title = props.label || t("friends.share");
  return <>
    <button type="button" className={"friend-share" + (props.compact ? " compact" : "")}
      onClick={() => setOpen(true)} title={title} aria-label={title}>
      <FriendsIcon />{!props.compact && title}
    </button>
    {open && createPortal(<FriendPicker {...props} close={() => setOpen(false)} />, document.body)}
  </>;
}

function FriendPicker({ kind, target, settings, prepare, close, label }: ShareProps & { close: () => void }) {
  const { t } = useTranslation();
  const history = useHistory();
  const dialog = useRef<HTMLDialogElement>(null);
  const [people, setPeople] = useState<Person[]>();
  const [busy, setBusy] = useState("");
  const [sent, setSent] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    const controller = new AbortController();
    friendsApi<Directory>("?picker=1", undefined, controller.signal)
      .then(data => setPeople(data.people.sort((a,b) => Number(b.online) - Number(a.online))))
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => { controller.abort(); node.close(); };
  }, []);
  async function send(to: string) {
    setFailed(false);
    setBusy(to);
    try {
      const result = await inviteFriend(to, kind, prepare ? await prepare() : target, settings);
      if (settings) history.push("/game/" + result.target);
      else setSent(prev => [...prev, to]);
    } catch { setFailed(true); }
    finally { setBusy(""); }
  }
  return <dialog ref={dialog} className="friend-picker" aria-labelledby="fp-title"
    onCancel={close} onClick={e => { if (e.target === e.currentTarget) close(); }}>
    <div className="friend-panel">
      <header><h2 id="fp-title">{label || t("friends.share")}</h2>
        <button type="button" onClick={close} aria-label={t("common.close")}>×</button></header>
      {failed && <p role="alert">{t("friends.failed")}</p>}
      {!people && !failed && <p>{t("profile.loading")}</p>}
      {people?.length === 0 && <p>{t("friends.none")}</p>}
      {people?.map(p => <div key={p.id} className="friend-row">
        <Identity person={p} />
        <button type="button" className="fr-btn primary" disabled={!!busy || sent.includes(p.id)} onClick={() => send(p.id)}>
          {sent.includes(p.id) ? t("friends.sent") : busy === p.id ? "…" : t("friends.send")}
        </button>
      </div>)}
    </div>
  </dialog>;
}

export function InvitationToast({ notice }: { notice: Notice }) {
  const { t } = useTranslation();
  const history = useHistory();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [failed, setFailed] = useState(false);
  async function respond(accept: boolean) {
    setBusy(true);
    try {
      const url = await answerInvite(notice.id, accept);
      setDone(true);
      if (url) history.push(url);
    } catch { setFailed(true); }
    finally { setBusy(false); }
  }
  if (done) return null;
  return <aside className="friend-toast" role="status">
    <h3>{t("friends.gameOffer", { name: notice.name })}</h3>
    <p>{t("friends.clock", { details: notice.details })}</p>
    {failed && <p role="alert">{t("friends.failed")}</p>}
    <div className="fr-actions">
      <button type="button" className="fr-btn primary" disabled={busy} onClick={() => respond(true)}>{t("friends.accept")}</button>
      <button type="button" className="fr-btn" disabled={busy} onClick={() => respond(false)}>{t("friends.decline")}</button>
    </div>
  </aside>;
}
