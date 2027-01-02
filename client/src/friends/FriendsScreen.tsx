import { useContext, useEffect, useState } from "react";
import { Link, useHistory } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { RoomTimeModal } from "../components/RoomTimeModal/RoomTimeModal";
import { getRoomTimeSettingsFromStorage, setRoomTimeSettingsToStorage } from "../utils/roomTimeStorage";
import { answerInvite, friendsApi, inviteFriend, type Directory, type Person } from "./api";
import { ProfileContext } from "../hooks/useUserAppearancePreload";
import { Identity, FriendsIcon } from "./FriendTools";

type Tab = "friends" | "requests" | "invites" | "search";
type Action = "request" | "accept" | "decline" | "remove" | "cancel";

export function FriendsScreen() {
  const { t, i18n } = useTranslation();
  const history = useHistory();
  const login = useContext(ProfileContext).login;
  const [tab, select] = useState<Tab>("friends");
  const [data, setData] = useState<Directory>();
  const [refresh, reload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [onlineOnly, filter] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Person[]>();
  const [removing, confirmRemove] = useState("");
  const [opponent, choose] = useState<Person>();
  const [clock, setClock] = useState(getRoomTimeSettingsFromStorage);
  const [hints, setHints] = useState(false);
  const [position, setPosition] = useState<"default" | "custom">("default");
  const [fen, setFen] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    friendsApi<Directory>("", undefined, controller.signal).then(setData).catch(error => {
      if (controller.signal.aborted) return;
      if (error.message === "401") history.replace("/login");
      else setFailed(true);
    });
    return () => controller.abort();
  }, [refresh, history]);

  const people = data?.people ?? [];
  const friends = people.filter(p => p.status === "friend").sort((a,b) =>
    Number(b.online) - Number(a.online) || a.name.localeCompare(b.name));
  const requests = people.filter(p => p.status !== "friend").sort((a,b) => Number(a.status === "outgoing") - Number(b.status === "outgoing"));
  const invites = data?.invites ?? [];
  const counts = { friends: friends.length, requests: requests.length, invites: invites.length };
  const rows = tab === "search" ? results?.map(p => people.find(other => other.id === p.id) ?? p)
    : tab === "requests" ? requests : tab === "friends" ? friends.filter(p => !onlineOnly || p.online) : undefined;

  function switchTab(next: Tab) {
    select(next);
    confirmRemove("");
    setFailed(false);
    if (next !== "search") reload(n => n + 1);
  }

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try { await action(); }
    catch { choose(undefined); setFailed(true); }
    finally { setBusy(false); }
  }

  function relationship(other: string, action: Action) {
    void run(async () => {
      await friendsApi("/relationship", { other, action });
      confirmRemove("");
      setData(await friendsApi<Directory>());
    });
  }

  function respond(id: string, accept: boolean) {
    void run(async () => {
      const url = await answerInvite(id, accept);
      if (url) history.push(url);
      else setData(prev => prev && { ...prev, invites: prev.invites.filter(i => i.id !== id) });
    });
  }

  function play() {
    if (!opponent) return;
    void run(async () => {
      const result = await inviteFriend(opponent.id, "game", undefined, {
        minutes: clock.timeMinutes, increment: clock.incrementSeconds, hints,
        fen: position === "custom" ? fen.trim() : undefined,
      });
      setRoomTimeSettingsToStorage(clock.timeMinutes, clock.incrementSeconds);
      history.push("/game/" + result.target);
    });
  }

  return <main className="friends-screen">
    <div className="friends-wrap">
      <header className="fr-header">
        <h1>
          <div className="-ml-2 flex items-center gap-1 text-[26px] sm:text-4xl">
            <Link to="/main" aria-label={t("puzzles.goHome")} title={t("puzzles.goHome")}
              className="grid size-11 shrink-0 place-items-center rounded-xl transition-colors hover:bg-white/10 focus-visible:outline-2">
              <svg aria-hidden="true" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M16 4 8 12l8 8" />
              </svg>
            </Link>
          </div>
          {t("friends.title")}
        </h1>
        <button type="button" className="fr-btn primary" onClick={() => switchTab("search")}>
          <FriendsIcon />{t("friends.find")}
        </button>
      </header>
      <nav className="fr-tabs">
        {(["friends","requests","invites"] as const).map(key =>
          <button key={key} aria-pressed={tab === key} onClick={() => switchTab(key)}>
            {t("friends." + key)}{counts[key] > 0 && <span>{counts[key]}</span>}
          </button>)}
      </nav>
      <section className="friend-panel">
        {tab === "friends" && <div className="fr-filters">
          <button aria-pressed={!onlineOnly} onClick={() => filter(false)}>{t("friends.all")}</button>
          <button aria-pressed={onlineOnly} onClick={() => filter(true)}><i/>{t("friends.count", { count: data?.online ?? 0 })}</button>
        </div>}
        {tab === "search" && login && !login.includes("@") && <p className="fr-login">{t("friends.yourLogin")} <b>@{login}</b></p>}
        {tab === "search" && <form className="fr-search" onSubmit={event => {
          event.preventDefault();
          void run(async () => setResults((await friendsApi<Directory>("/search?q=" + encodeURIComponent(query.trim()))).people));
        }}>
          <input type="search" autoFocus maxLength={21} disabled={busy} placeholder={t("friends.placeholder")}
            aria-label={t("friends.placeholder")} value={query} onChange={event => { setQuery(event.target.value); setResults(undefined); }} />
          <button className="fr-btn primary" disabled={busy || query.trim().replace(/^@/,"").length < 3}>{t("friends.search")}</button>
        </form>}
        {failed && <p role="alert">{t("friends.failed")} <button onClick={() => reload(n => n + 1)}>{t("puzzles.retry")}</button></p>}
        {!data && !failed && <p>{t("profile.loading")}</p>}
        {data && (rows?.length === 0 || (tab === "invites" && !invites.length)) &&
          <div className="fr-empty"><FriendsIcon /><p>{t(tab === "friends" ? onlineOnly ? "friends.noOnline" : "friends.none"
            : tab === "search" ? "friends.notFound" : tab === "invites" ? "friends.noInvites" : "friends.noRequests")}</p></div>}
        {rows?.map(p => <div key={p.id} className="friend-row">
          <Identity person={p} />
          <div className="fr-actions">
            {p.status === "friend" && (removing === p.id ? <>
              <button className="fr-btn danger" disabled={busy} onClick={() => relationship(p.id, "remove")}>{t("friends.remove")}</button>
              <button className="fr-btn" onClick={() => confirmRemove("")}>{t("common.cancel")}</button>
            </> : <>
              <button className="fr-btn primary" disabled={busy} onClick={() => choose(p)}>{t("friends.play")}</button>
              <button className="fr-btn" aria-label={t("friends.remove")} title={t("friends.remove")} onClick={() => confirmRemove(p.id)}>•••</button>
            </>)}
            {p.status === "incoming" && <>
              <button className="fr-btn primary" disabled={busy} onClick={() => relationship(p.id, "accept")}>{t("friends.accept")}</button>
              <button className="fr-btn" disabled={busy} onClick={() => relationship(p.id, "decline")}>{t("friends.decline")}</button>
            </>}
            {p.status === "outgoing" && <button className="fr-btn" disabled={busy} onClick={() => relationship(p.id, "cancel")}>{t("friends.cancel")}</button>}
            {!p.status && <button className="fr-btn primary" disabled={busy} onClick={() => relationship(p.id, "request")}>{t("friends.add")}</button>}
          </div>
        </div>)}
        {tab === "invites" && invites.map(invite => {
          const sender = friends.find(p => p.id === invite.from);
          return sender && <div className="friend-row" key={invite.id}>
            <div className="fr-invite">
              <Identity person={sender} />
              <b>{t("friends." + invite.kind)} {invite.details}</b>
              <small>{new Date(invite.createdAt).toLocaleString(i18n.language, { dateStyle: "medium", timeStyle: "short" })}</small>
            </div>
            <div className="fr-actions">
              <button className="fr-btn primary" disabled={busy} onClick={() => respond(invite.id,true)}>{t(invite.kind === "game" ? "friends.accept" : "friends.open")}</button>
              <button className="fr-btn" disabled={busy} onClick={() => respond(invite.id,false)}>{t("friends.decline")}</button>
            </div>
          </div>;
        })}
      </section>
      {opponent && <RoomTimeModal isOpen isCreating={busy} timeMinutes={clock.timeMinutes}
        incrementSeconds={clock.incrementSeconds} withAIhints={hints}
        subtitle={t("friends.sendGame", { name: opponent.name })} confirmLabel={t("friends.send")}
        onChangeTimeMinutes={timeMinutes => setClock({ ...clock, timeMinutes })}
        onChangeIncrementSeconds={incrementSeconds => setClock({ ...clock, incrementSeconds })}
        onChangeWithAIhints={setHints} onClose={() => choose(undefined)} onConfirm={play}
        startPositionMode={position} customFEN={fen} onChangeStartPositionMode={setPosition} onChangeCustomFEN={setFen}
      />}
    </div>
  </main>;
}
