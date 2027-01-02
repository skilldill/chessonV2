import { ShareWithFriend } from "../../friends/FriendTools";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { API_PREFIX } from "../../constants/api";
import WhiteKnight from "../../assets/pieces/magicPieces/knight-white.webp";
import BlackKnight from "../../assets/pieces/magicPieces/knight-black.webp";
import { timedDurations, timedIncrements } from "../../utils/puzzleTraining";

const endpoint = `${API_PREFIX}/puzzles/timed/challenges`;
const validId = /^[A-Za-z0-9_-]{16}$/;
export type Challenge = { id: string; seconds: number; increment: number; score: number };

export function Invitation({ id, onStart }: { id: string; onStart: (challenge: Challenge) => void }) {
  const { t } = useTranslation();
  const [invite, setInvite] = useState<Challenge>();
  const [error, setError] = useState<"missing" | "network">();
  const [request, setRequest] = useState(0);

  useEffect(() => {
    if (!validId.test(id)) {
      setError("missing");
      return;
    }
    const controller = new AbortController();
    fetch(`${endpoint}/${id}`, { signal: controller.signal }).then(async response => {
      if (response.status === 404) {
        if (!controller.signal.aborted) setError("missing");
        return;
      }
      const data = await response.json();
      if (!response.ok || !data.success || !timedDurations.includes(data.seconds) ||
          !timedIncrements.includes(data.increment) || !Number.isInteger(data.score)) throw new Error();
      if (!controller.signal.aborted) setInvite({ id, seconds: data.seconds, increment: data.increment, score: data.score });
    }).catch(() => {
      if (!controller.signal.aborted) setError("network");
    });
    return () => controller.abort();
  }, [id, request]);

  return <main className="timed-screen">
    <section className="winter-card timed-finish" data-tone="blue">
      <div className="flex">
        <Link to="/puzzles" className="inline-flex min-h-11 items-center gap-2">
          <span aria-hidden="true">←</span> {t("puzzles.controls.leave")}
        </Link>
      </div>
      {invite ? <>
        <img alt="" src={BlackKnight} className="mx-auto mb-3 h-24 object-contain drop-shadow-xl" />
        <h1 className="text-2xl font-bold">{t("challenge.title")}</h1>
        <div className="mt-5 rounded-2xl border border-white/10 bg-black/20 py-4">
          <dl className="grid grid-cols-2 divide-x divide-white/15 text-xs font-medium text-sky-100 min-[360px]:text-sm">
            <div>
              <dt>{t("timed.solved")}</dt>
              <dd className="mt-1 text-5xl font-bold text-emerald-300 tabular-nums min-[400px]:text-6xl">{invite.score}</dd>
            </div>
            <div>
              <dt>{t("timed.base")}</dt>
              <dd className="mt-1 text-5xl font-bold whitespace-nowrap text-white tabular-nums min-[400px]:text-6xl">
                {invite.seconds}<span className="text-[0.42em] font-semibold"> {t("timed.secondsUnit")}</span>
              </dd>
            </div>
          </dl>
          {invite.increment > 0 && <p className="mx-3 mt-4 border-t border-white/10 pt-3 text-sm text-balance text-emerald-200">
            {t("challenge.bonus", { count: invite.increment })}
          </p>}
        </div>
        <p className="my-5 font-semibold">{t(invite.score === 100 ? "challenge.match" : "challenge.question")}</p>
        <button type="button" className="timed-primary w-full" onClick={() => onStart(invite)}>
          {t(invite.score === 100 ? "challenge.accept" : "challenge.beat")}
        </button>
      </> : error ? <>
        <h1 className="text-xl font-semibold">{t("challenge.title")}</h1>
        <p className="my-5" role="alert">{t(error === "missing" ? "challenge.unavailable" : "challenge.loadError")}</p>
        {error === "network" && <button type="button" className="timed-primary" onClick={() => {
          setError(undefined);
          setRequest(n => n + 1);
        }}>{t("puzzles.retry")}</button>}
      </> : <p role="status">{t("challenge.loading")}</p>}
    </section>
  </main>;
}

export function Comparison({ solved, target }: { solved: number; target: number }) {
  const { t } = useTranslation();
  return <>
    <h1 className="text-2xl font-bold">{t(solved === target ? "challenge.tie" : solved > target ? "challenge.win" : "challenge.loss")}</h1>
    <dl className="mt-5 grid grid-cols-2 divide-x divide-white/15 rounded-2xl bg-black/20 py-4">
      {[solved, target].map((points, index) => (
        <div key={index}>
          <dt className="text-sm text-white/80">{t(index === 0 ? "challenge.you" : "challenge.friend")}</dt>
          <dd className={`mt-1 text-5xl font-bold tabular-nums ${points > Math.min(solved, target) ? "text-emerald-300" : ""}`}>{points}</dd>
        </div>
      ))}
    </dl>
  </>;
}

export function ShareChallenge({ receipt, reply }: { receipt: string; reply: boolean }) {
  const { t, i18n } = useTranslation();
  const [challenge, setChallenge] = useState<{ id: string; url: string }>();
  const link = challenge?.url;
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<"copied" | "manual" | "error">();
  const input = useRef<HTMLInputElement>(null);

  async function prepareLink() {
    let url = link;
    if (!url) {
      const response = await fetch(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ receipt }),
      });
      const data = await response.json();
      if (!response.ok || !data.success || !validId.test(data.id)) throw new Error();
      const invite = new URL("/challenge/" + data.id, window.location.origin);
      // One production URL for both apps. The reverse proxy routes phones to mobile.
      if (invite.hostname === "mobile.chesson.me") invite.hostname = "game.chesson.me";
      if (i18n.resolvedLanguage === "en") invite.searchParams.set("lang", "en");
      url = invite.href;
      setChallenge({ id: data.id, url });
    }
    return url;
  }

  async function share() {
    setBusy(true);
    setStatus(undefined);
    try {
      const url = await prepareLink();
      try {
        await navigator.clipboard.writeText(url);
        setStatus("copied");
      } catch {
        setStatus("manual");
        window.requestAnimationFrame(() => input.current?.select());
      }
    } catch {
      setStatus("error");
    } finally {
      setBusy(false);
    }
  }

  const label = t(busy ? "common.creating" : link ? "share.copyLink" : reply ? "challenge.reply" : "challenge.share");
  return <div className="min-w-0">
    <button type="button" disabled={busy} onClick={share} className="timed-challenge" aria-label={label}>
      <img src={WhiteKnight} alt="" draggable={false} />
      <span className="flex min-w-0 flex-col items-center gap-2">
        <span className="text-balance leading-tight font-bold">{label}</span>
        <span className="flex items-center justify-center gap-1 text-xs min-[360px]:text-[0.8125rem] leading-tight font-medium text-violet-100">
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M10 14l4-4M7 11l-2 2a4.25 4.25 0 0 0 6 6l2-2M11 7l2-2a4.25 4.25 0 0 1 6 6l-2 2" />
          </svg>
          {t("challenge.lifetime")}
        </span>
      </span>
      <img src={BlackKnight} alt="" draggable={false} />
    </button>
    {challenge && <ShareWithFriend kind="challenge" target={challenge.id} />}
    {link && <input ref={input} readOnly aria-label={t("challenge.link")} value={link}
      className="mt-3 w-full select-text rounded-lg border border-white/20 bg-black/25 p-2 text-sm"
      onFocus={event => event.currentTarget.select()} onClick={event => event.currentTarget.select()} />}
    <p role="status" className="mt-2 text-sm text-white/80 empty:hidden">
      {status === "copied" && <span className="text-emerald-300">{t("share.linkCopied")}</span>}
      {status === "error" && t("challenge.shareError")}
      {status === "manual" && t("challenge.manual")}
    </p>
  </div>;
}
