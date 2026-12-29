import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { API_PREFIX } from "../../constants/api";
import Knight from "../../assets/pieces/magicPieces/knight-black.png";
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
    <section className="winter-card timed-result" data-tone="blue">
      {invite ? <>
        <img alt="" src={Knight} className="mx-auto mb-4 h-28 object-contain drop-shadow-xl" />
        <h1 className="text-2xl font-bold">{t("challenge.title")}</h1>
        <p className="mt-4 text-lg text-sky-100">{t("challenge.invite", { count: invite.score, seconds: invite.seconds })}</p>
        {invite.increment > 0 && <p className="mt-1 text-sm text-emerald-200">
          {t("challenge.bonus", { count: invite.increment })}
        </p>}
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
      <Link to="/puzzles" className="mt-3 block py-2 text-sm text-white/75 hover:text-white">{t("puzzles.backToPuzzles")}</Link>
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
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<"copied" | "manual" | "error">();
  const input = useRef<HTMLInputElement>(null);

  async function share() {
    setBusy(true);
    setStatus(undefined);
    try {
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
        setLink(url);
      }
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

  return <div className="mb-3">
    {link && <input ref={input} readOnly aria-label={t("challenge.link")} value={link}
      className="mb-2 w-full select-text rounded-lg border border-white/20 bg-black/25 p-2 text-sm"
      onFocus={event => event.currentTarget.select()} onClick={event => event.currentTarget.select()} />}
    <button type="button" disabled={busy} onClick={share}
      className="min-h-12 w-full cursor-pointer rounded-xl border border-sky-200/30 bg-sky-200/10 px-2 font-semibold text-sky-100 hover:bg-sky-200/20 disabled:opacity-60">
      {t(busy ? "common.creating" : link ? "share.copyLink" : reply ? "challenge.reply" : "challenge.share")}
    </button>
    <p role="status" className="mt-2 text-sm text-white/80">
      {status === "copied" && <span className="text-emerald-300">{t("share.linkCopied")} </span>}
      {status === "error" ? t("challenge.shareError") : status === "manual" ? t("challenge.manual") : t("challenge.lifetime")}
    </p>
  </div>;
}
