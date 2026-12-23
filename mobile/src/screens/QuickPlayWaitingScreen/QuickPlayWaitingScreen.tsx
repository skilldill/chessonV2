import { useEffect, useMemo, useState } from "react";
import { useHistory, useLocation } from "react-router-dom";
import { API_PREFIX } from "../../constants/api";
import { WarmupPuzzles } from "./WarmupPuzzles";
import { useTranslation } from "react-i18next";

const QUICK_PLAY_GUEST_ID_KEY = "quickPlayGuestId";
const QUICK_PLAY_PROFILE_KEY = "quickPlayProfile";
const QUICK_PLAY_ROOM_ID_KEY = "quickPlayRoomId";
const QUICK_PLAY_GUEST_NICKNAME_KEY = "quickPlayGuestNickname";

const GUEST_CAT_WORDS = [
  "Mad", "Fury", "Good", "Big", "Small", "Swift", "Lucky", "Brave",
  "Calm", "Wild", "Sharp", "Rapid", "Bold", "Mighty", "Sneaky", "Quiet",
  "Storm", "Silver", "Golden", "Cosmic",
];

type RandomMatchResponse = {
  success: boolean;
  status?: "idle" | "waiting" | "matched";
  roomId?: string;
};

function useTimeControlFromQuery() {
  const location = useLocation();
  return useMemo(() => {
    const params = new URLSearchParams(location.search);
    const parsedMinutes = Number(params.get("timeMinutes"));
    const parsedIncrement = Number(params.get("incrementSeconds"));
    const timeMinutes = Number.isFinite(parsedMinutes) && parsedMinutes > 0 ? Math.floor(parsedMinutes) : 10;
    const incrementSeconds = Number.isFinite(parsedIncrement) && parsedIncrement >= 0 ? Math.floor(parsedIncrement) : 0;
    return { timeMinutes, incrementSeconds };
  }, [location.search]);
}

function getOrCreateQuickPlayGuestId() {
  const existingGuestId = localStorage.getItem(QUICK_PLAY_GUEST_ID_KEY);
  if (existingGuestId) return existingGuestId;
  const generatedGuestId = randomId();
  localStorage.setItem(QUICK_PLAY_GUEST_ID_KEY, generatedGuestId);
  return generatedGuestId;
}

function createStableGuestNickname(guestId: string) {
  let hash = 0;
  for (let i = 0; i < guestId.length; i++) {
    hash = (hash * 31 + guestId.charCodeAt(i)) >>> 0;
  }
  const word = GUEST_CAT_WORDS[hash % GUEST_CAT_WORDS.length] || "Mad";
  return `${word} cat`;
}

function getOrCreateQuickPlayGuestNickname(guestId: string) {
  const existingNickname = localStorage.getItem(QUICK_PLAY_GUEST_NICKNAME_KEY);
  if (existingNickname) return existingNickname;
  const nickname = createStableGuestNickname(guestId);
  localStorage.setItem(QUICK_PLAY_GUEST_NICKNAME_KEY, nickname);
  return nickname;
}

function randomId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join("");
}

export function QuickPlayWaitingScreen() {
  const { t } = useTranslation();
  const history = useHistory();
  const { timeMinutes, incrementSeconds } = useTimeControlFromQuery();
  const [phase, setPhase] = useState<"joiningQueue" | "findingOpponent" | "reconnecting">("joiningQueue");
  const [showPuzzles, setShowPuzzles] = useState(false);

  useEffect(() => {
    const guestId = getOrCreateQuickPlayGuestId();
    const key = "quickPlayAttempt";
    const attemptId = sessionStorage.getItem(key) || randomId();
    sessionStorage.setItem(key, attemptId);
    const connectionId = randomId();
    const query = new URLSearchParams({ guestId, connectionId, timeMinutes: String(timeMinutes), incrementSeconds: String(incrementSeconds) });
    const base = API_PREFIX + "/random-match";
    let active = true;
    let matched = false;
    let timer: number | undefined;
    let joinRequest: Promise<Response> | undefined;

    function leave() {
      if (!joinRequest || matched) return;
      void fetch(base + "/leave?" + query, {
        method: "DELETE", credentials: "include", keepalive: true,
      }).catch(() => undefined);
    }

    async function poll(join: boolean) {
      if (!active || matched) return;
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 8000);
      try {
        const options = { credentials: "include", signal: controller.signal } as const;
        let response: Response;
        if (join) {
          joinRequest = fetch(base + "/join", {
            ...options, method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ guestId, connectionId, attemptId, timeMinutes, incrementSeconds }),
          });
          response = await joinRequest;
        } else {
          response = await fetch(base + "/status?" + query, options);
        }
        const data: RandomMatchResponse = await response.json();
        if (!active) return;
        if (!response.ok || !data.success) throw new Error("Queue unavailable");
        if (data.status === "matched" && data.roomId) {
          const playerName = getOrCreateQuickPlayGuestNickname(guestId);
          localStorage.setItem(QUICK_PLAY_PROFILE_KEY, JSON.stringify({ playerName, avatar: "0" }));
          localStorage.removeItem("gameData");
          localStorage.setItem(QUICK_PLAY_ROOM_ID_KEY, data.roomId);
          matched = true;
          history.replace("/game/" + data.roomId);
          return;
        }
        const waiting = data.status === "waiting";
        setPhase(waiting ? "findingOpponent" : "reconnecting");
        if (waiting) setShowPuzzles(true);
        timer = window.setTimeout(() => poll(!waiting), waiting ? 1500 : 500);
      } catch {
        if (!active) return;
        setPhase("reconnecting");
        timer = window.setTimeout(() => poll(true), 3000);
      } finally {
        window.clearTimeout(timeout);
      }
    }

    // Defer the first join until after React's development-only effect replay.
    timer = window.setTimeout(() => poll(true), 0);
    window.addEventListener("pagehide", leave);
    return () => {
      active = false;
      window.clearTimeout(timer);
      window.removeEventListener("pagehide", leave);
      if (joinRequest && sessionStorage.getItem(key) === attemptId) sessionStorage.removeItem(key);
      if (joinRequest && !matched) void joinRequest.then(leave, leave);
    };
  }, [history, timeMinutes, incrementSeconds]);

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-back-primary px-3 py-4 text-white">
      <div className="flex w-full max-w-[clamp(300px,calc(100dvh-244px),620px)] flex-col gap-4">
        <header className="flex items-center justify-between gap-2 rounded-2xl border border-indigo-400/30 bg-gradient-to-r from-indigo-500/20 to-cyan-400/5 px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <span aria-hidden="true" className={`relative flex size-3 shrink-0 ${phase === "reconnecting" ? "text-amber-300" : "text-emerald-300"}`}>
              <span className="absolute size-full rounded-full bg-current opacity-50 motion-safe:animate-ping" />
              <span className="relative size-full rounded-full bg-current" />
            </span>
            <div>
              <p role="status" className="text-sm font-semibold sm:text-base">{t("quick." + phase)}</p>
              <p className="text-xs text-indigo-200">{t("room.quickPlay")} · {timeMinutes} + {incrementSeconds}</p>
            </div>
          </div>
          <button type="button" aria-label={t("quick.leaveQueue")} onClick={() => history.replace("/main")}
            className="min-h-11 cursor-pointer rounded-xl border border-white/15 bg-white/5 px-3 text-sm font-medium hover:bg-white/15">
            {t("common.cancel")}
          </button>
        </header>
        <div className="grid min-h-[calc(min(100vw-24px,620px,max(230px,100dvh-244px))+96px)] items-center">
          {showPuzzles && <WarmupPuzzles />}
        </div>
      </div>
    </main>
  );
}

export default QuickPlayWaitingScreen;
