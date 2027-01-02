import type { Notice } from "../friends/api";
import { useEffect, useState } from "react";
import { useHistory } from "react-router-dom";
import { API_PREFIX } from "../constants/api";

const timeControl = "timeMinutes=10&incrementSeconds=0";

export const useQuickPlayEntry = () => {
  const history = useHistory();
  const [invitation, setInvitation] = useState<Notice>();
  const [opponentWaiting, setOpponentWaiting] = useState(false);

  useEffect(() => {
    let timer: number | undefined;
    let request: AbortController | undefined;

    async function checkQueue() {
      const controller = new AbortController();
      request = controller;
      const timeout = window.setTimeout(() => controller.abort(), 4000);
      try {
        const query = new URLSearchParams(timeControl);
        query.set("home", "1");
        const guestId = localStorage.getItem("quickPlayGuestId");
        if (guestId) query.set("guestId", guestId);
        const response = await fetch(`${API_PREFIX}/random-match/status?${query}`, {
          credentials: "include", cache: "no-store", signal: controller.signal,
        });
        const data = await response.json();
        if (request === controller) {
          setInvitation(response.ok && data.success ? data.invitation : undefined);
          // A player already waiting in another tab counts towards this same queue.
          setOpponentWaiting(response.ok && data.success === true && data.status === "idle" && data.queueCountForTimeControl > 0);
        }
      } catch {
        if (request === controller) setOpponentWaiting(false);
      } finally {
        window.clearTimeout(timeout);
        if (request === controller) timer = window.setTimeout(checkQueue, 3000);
      }
    }

    function stop() {
      window.clearTimeout(timer);
      request?.abort();
      request = undefined;
    }

    function refresh() {
      stop();
      setOpponentWaiting(false);
      if (!document.hidden) void checkQueue();
    }

    refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  const openQuickPlay = () => {
    localStorage.removeItem("gameData");
    localStorage.removeItem("wsClientId");
    localStorage.removeItem("quickPlayRoomId");
    localStorage.removeItem("quickPlayGuestNickname");
    sessionStorage.removeItem("quickPlayAttempt");
    history.push(`/quick-play?${timeControl}`);
  };

  return { invitation, quickPlayLabel: "10 min + 0 sec", opponentWaiting, openQuickPlay };
};
