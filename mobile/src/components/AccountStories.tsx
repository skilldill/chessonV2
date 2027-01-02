import { useContext, useEffect, useRef, useState, type PointerEvent } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { dismissAccountStories, shouldSkipAccountStories } from "../utils/accountStories";
import { ProfileContext } from "../hooks/useUserAppearancePreload";
import { MEM_AVATARS } from "../constants/avatars";
import whiteKnight from "../assets/pieces/magicPieces/knight-white.png";
import blackKnight from "../assets/pieces/magicPieces/knight-black.png";
import queen from "../assets/pieces/magicPieces/queen-white.png";
import light from "../assets/pieces/magicPieces/square-light.png";
import dark from "../assets/pieces/magicPieces/square-dark.png";
import { StreakFire } from "./StreakFire";
import "./account-stories.css";

const stories = ["activity", "streak", "friends", "theme"] as const;

const heatmap = [
  "02120013101020", "11023202330341", "00211320132413", "12010133422334",
  "20123014234123", "01022203341224", "10210320323114",
];

function Artwork({ story }: { story: typeof stories[number] }) {
  switch (story) {
    case "activity":
      return <div className="story-calendar">
        <div className="story-grid">
          {heatmap.map((row, y) => [...row].map((level, x) =>
            <i key={y * row.length + x} data-level={level} />))}
        </div>
        <img src={whiteKnight} alt="" />
      </div>;
    case "streak":
      return <div className="story-fire">
        <StreakFire />
        <div className="story-week">{Array.from({ length: 7 }, (_, i) =>
          <svg key={i} viewBox="0 0 32 32"><circle cx="16" cy="16" r="15" />
            <path d="m9 16 5 5 9-10" fill="none" stroke="#812605" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>)}</div>
      </div>;
    case "friends":
      return <div className="story-duel">
        <svg viewBox="0 0 320 240" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="4 7">
          <path d="M58 120a102 90 0 1 1 204 0 102 90 0 1 1-204 0" />
        </svg>
        {[1, 4].map(i => <div key={i}><img src={MEM_AVATARS[i]} alt="" /></div>)}
        <b>VS</b>
      </div>;
    case "theme":
      return <div className="story-magic">
        <div>{Array.from({ length: 32 }, (_, i) =>
          <img key={i} src={(i + Math.floor(i / 8)) % 2 ? dark : light} alt="" />)}</div>
        <img src={blackKnight} alt="" /><img src={whiteKnight} alt="" /><img src={queen} alt="" />
      </div>;
  }
}

type Props = { mobile?: boolean; onShow?: () => void };

export function AccountStories({ mobile, onShow }: Props) {
  const { isGuest, loading } = useContext(ProfileContext);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (loading || !isGuest) return;
    function offer() {
      if (shouldSkipAccountStories() || document.hidden || !navigator.onLine ||
          document.querySelector('dialog[open], [aria-modal="true"], [data-app-update]')) return;
      try {
        if (localStorage.getItem("gameData")) return;
      } catch { /* Use the in-memory flag if storage is unavailable. */ }
      setOpen(true);
    }
    offer();
    document.addEventListener("visibilitychange", offer);
    return () => document.removeEventListener("visibilitychange", offer);
  }, [loading, isGuest]);

  if (!open || !isGuest) return null;
  return <StoryDialog mobile={mobile} onShow={onShow} dismiss={() => setOpen(false)} />;
}

function StoryDialog({ mobile, onShow, dismiss }: Props & { dismiss: () => void }) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const start = useRef<{ x: number; y: number; time: number } | undefined>(undefined);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [hidden, setHidden] = useState(document.hidden);
  const [holding, setHolding] = useState(false);
  const story = stories[index];
  const last = index === stories.length - 1;

  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    node.focus({ preventScroll: true });
    dismissAccountStories();
    onShow?.();
    const visibility = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      node.close();
    };
  }, [onShow]);

  function step(direction: number) {
    if (last && direction > 0) dismiss();
    else setIndex(Math.max(0, index + direction));
  }

  function pointerUp(event: PointerEvent<HTMLDivElement>) {
    const origin = start.current;
    setHolding(false);
    start.current = undefined;
    if (!origin) return;
    const dx = event.clientX - origin.x;
    const dy = event.clientY - origin.y;
    if (Math.abs(dy) > Math.abs(dx) && dy > 64) return dismiss();
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) return step(dx < 0 ? 1 : -1);
    if (Math.hypot(dx, dy) < 14 && event.timeStamp - origin.time < 400) {
      const rect = event.currentTarget.getBoundingClientRect();
      step(event.clientX < rect.left + rect.width * .35 ? -1 : 1);
    }
  }

  return <dialog ref={dialog} className={"account-stories" + (mobile ? " fullscreen" : "")}
    data-story={story} data-paused={paused || hidden || holding} aria-labelledby="story-title"
    onCancel={dismiss} onClick={event => { if (event.target === event.currentTarget) dismiss(); }}
    onKeyDown={event => {
      if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        event.preventDefault();
        step(event.key === "ArrowRight" ? 1 : -1);
      }
    }}>
    <div className="story-frame">
      <div className="story-steps">
        {stories.map((key, i) => <button key={key} type="button" aria-label={t("stories." + key)}
          aria-current={index === i ? "step" : undefined} onClick={() => setIndex(i)}>
          <span>{i <= index && <i key={index} className={index === i ? "story-running" : ""}
            onAnimationEnd={() => step(1)} />}</span>
        </button>)}
      </div>
      <header>
        <img src="/chesson-logo.svg" alt="ChessOn" />
        <button type="button" aria-label={t(paused ? "stories.play" : "stories.pause")} onClick={() => setPaused(!paused)}>
          <svg viewBox="0 0 24 24" fill="currentColor"><path d={paused ? "M6 3v18l15-9Z" : "M5 4h5v16H5zM14 4h5v16h-5z"} /></svg>
        </button>
        <button type="button" aria-label={t("common.close")} onClick={dismiss}>
          <svg viewBox="0 0 24 24"><path d="m5 5 14 14M19 5 5 19" /></svg>
        </button>
      </header>
      <div className="story-content" onPointerDown={event => {
        if (!event.isPrimary || event.button !== 0 || (event.target as Element).closest("button")) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        start.current = { x: event.clientX, y: event.clientY, time: event.timeStamp };
        setHolding(true);
      }} onPointerUp={pointerUp} onPointerCancel={() => { start.current = undefined; setHolding(false); }}>
        <div className="story-stage">
          <div className="story-art" key={story} aria-hidden="true"><Artwork story={story} /></div>
          {index > 0 && <button className="story-prev" type="button" aria-label={t("stories.prev")} onClick={() => step(-1)}>
            <svg viewBox="0 0 24 24"><path d="m15 5-7 7 7 7" /></svg>
          </button>}
          <button className="story-next" type="button" aria-label={t(last ? "stories.done" : "stories.next")} onClick={() => step(1)}>
            <svg viewBox="0 0 24 24"><path d={last ? "m4 12 5 5L20 6" : "m9 5 7 7-7 7"} /></svg>
          </button>
        </div>
        <div className="story-copy" aria-live="polite" aria-atomic="true">
          <strong>{t("stories." + story)}</strong>
          <h2 id="story-title">{t("stories." + story + "Title")}</h2>
          <p>{t("stories." + story + "Text")}</p>
        </div>
      </div>
      <Link to="/login" className="story-auth">{t("stories.signIn")}
        <svg viewBox="0 0 24 24"><path d="M4 12h16m-7-7 7 7-7 7" /></svg>
      </Link>
    </div>
  </dialog>;
}
