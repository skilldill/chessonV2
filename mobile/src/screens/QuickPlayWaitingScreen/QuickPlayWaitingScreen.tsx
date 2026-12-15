import { useEffect, useMemo, useRef, useState } from "react";
import { useHistory, useLocation } from "react-router-dom";
import { API_PREFIX } from "../../constants/api";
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
  totalPlayersInRandomQueue?: number;
  queueCountForTimeControl?: number;
  error?: string;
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
  const generatedGuestId =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "")
      : `${Date.now()}_${Math.random().toString(36).slice(2)}`;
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

const QuickPlayWaitingScreen: React.FC = () => {
  const { t } = useTranslation();
  const history = useHistory();
  const { timeMinutes, incrementSeconds } = useTimeControlFromQuery();
  const guestIdRef = useRef<string>(getOrCreateQuickPlayGuestId());
  const guestNicknameRef = useRef<string>(getOrCreateQuickPlayGuestNickname(guestIdRef.current));
  const [isJoining, setIsJoining] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [playersInRandomQueue, setPlayersInRandomQueue] = useState(0);
  const [playersInCurrentTimeControl, setPlayersInCurrentTimeControl] = useState(0);
  const cancelSearchRef = useRef<() => Promise<void>>(async () => {});
  const pendingLeaveRef = useRef(Promise.resolve());

  const joinQueue = async () => {
    const response = await fetch(`${API_PREFIX}/random-match/join`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ timeMinutes, incrementSeconds, guestId: guestIdRef.current }),
    });
    return response.json() as Promise<RandomMatchResponse>;
  };

  const fetchStatus = async () => {
    const response = await fetch(
      `${API_PREFIX}/random-match/status?timeMinutes=${timeMinutes}&incrementSeconds=${incrementSeconds}&guestId=${guestIdRef.current}`,
      { credentials: "include" }
    );
    return response.json() as Promise<RandomMatchResponse>;
  };

  const leaveQueue = async () => {
    try {
      await fetch(`${API_PREFIX}/random-match/leave?guestId=${guestIdRef.current}`, {
        method: "DELETE",
        credentials: "include",
        keepalive: true,
      });
    } catch (leaveError) {
      console.error("Failed to leave random queue:", leaveError);
    }
  };

  useEffect(() => {
    let active = true;
    let matched = false;
    let pollTimeoutId: number | undefined;
    let joinRequest: Promise<RandomMatchResponse> | undefined;

    const cancelSearch = () => {
      if (!active) return pendingLeaveRef.current;
      active = false;
      window.clearTimeout(pollTimeoutId);
      if (joinRequest && !matched) {
        pendingLeaveRef.current = joinRequest.catch(() => undefined).then(leaveQueue);
      }
      return pendingLeaveRef.current;
    };
    cancelSearchRef.current = cancelSearch;

    const handleServerResponse = (data: RandomMatchResponse) => {
      if (typeof data.totalPlayersInRandomQueue === "number") {
        setPlayersInRandomQueue(data.totalPlayersInRandomQueue);
      }
      if (typeof data.queueCountForTimeControl === "number") {
        setPlayersInCurrentTimeControl(data.queueCountForTimeControl);
      }
      if (data.success && data.status === "matched" && data.roomId) {
        localStorage.setItem(
          QUICK_PLAY_PROFILE_KEY,
          JSON.stringify({ playerName: guestNicknameRef.current, avatar: "0" })
        );
        localStorage.removeItem("gameData");
        localStorage.setItem(QUICK_PLAY_ROOM_ID_KEY, data.roomId);
        matched = true;
        history.replace(`/game/${data.roomId}`);
        return false;
      }

      if (!data.success || data.status !== "waiting") {
        setError(data.error || t("quick.failedJoinQueue"));
        return false;
      }
      return true;
    };

    const pollStatus = async () => {
      try {
        const statusData = await fetchStatus();
        if (!active || !handleServerResponse(statusData)) return;
      } catch (pollError) {
        console.error("Random queue poll failed:", pollError);
      }
      if (active) pollTimeoutId = window.setTimeout(pollStatus, 1000);
    };

    const startMatching = async () => {
      await pendingLeaveRef.current;
      if (!active) return;

      try {
        setIsJoining(true);
        setError(null);
        joinRequest = joinQueue();
        const joinData = await joinRequest;
        if (active && handleServerResponse(joinData)) {
          pollTimeoutId = window.setTimeout(pollStatus, 1000);
        }
      } catch (joinError) {
        console.error("Failed to join random queue:", joinError);
        if (active) setError(t("quick.failedConnectQueue"));
      } finally {
        if (active) setIsJoining(false);
      }
    };

    void startMatching();

    return () => {
      void cancelSearch();
    };
  }, [history, incrementSeconds, t, timeMinutes]);

  const leave = async () => {
    await cancelSearchRef.current();
    window.location.href = "/main";
  }

  return (
    <div className="w-full min-h-full flex justify-center items-center py-4" style={{ height: window.innerHeight }}>
      <div className="max-w-[432px] w-full flex flex-col items-center gap-6 px-4">
        <div className="flex items-center gap-2">
          <h2 className="text-white text-2xl font-semibold text-center">{t("quick.findingOpponent")}</h2>
          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-amber-400/90 text-amber-950">
            Beta
          </span>
        </div>

        <div className="w-full rounded-xl border border-white/10 bg-white/5 px-6 py-5 text-white/90 text-center">
          <p className="text-lg font-semibold">{t("quick.timeControl", { timeMinutes, incrementSeconds })}</p>
          <p className="mt-2 text-sm text-white/70">{t("quick.playersMatchmaking", { count: playersInRandomQueue })}</p>
          <p className="mt-1 text-sm text-white/70">{t("quick.inThisQueue", { count: playersInCurrentTimeControl })}</p>
        </div>

        {error ? (
          <div className="w-full rounded-xl border border-red-500/50 bg-red-500/15 px-4 py-3 text-red-200 text-sm text-center">
            {error}
          </div>
        ) : (
          <div className="w-full rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-white/80 text-sm text-center">
            {isJoining ? t("quick.joiningQueue") : t("quick.waitingOpponent")}
          </div>
        )}

        <div className="flex flex-col gap-3 w-full">
          <button
            type="button"
            onClick={leave}
            color="danger"
            className="flex-1 rounded-lg text-sm font-semibold bg-white/5 text-white/80 cursor-pointer transition-all duration-200 active:scale-[0.98] focus:outline-none border border-white/10 touch-manipulation min-h-[44px]"
          >
            {t("quick.leaveQueue")}
          </button>
        </div>
      </div>
    </div>
  );
};

export default QuickPlayWaitingScreen;
