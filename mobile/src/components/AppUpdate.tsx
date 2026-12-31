import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router-dom";

const reloadKey = "chesson:last-update-reload";

function canAutoUpdate() {
  try {
    // Do not reload repeatedly if a proxy still serves an older HTML document.
    return Date.now() - Number(sessionStorage.getItem(reloadKey)) > 60_000;
  } catch {
    return false;
  }
}

function reload(automatic = false) {
  if (document.hidden || !navigator.onLine) return;
  try {
    sessionStorage.setItem(reloadKey, String(Date.now()));
  } catch {
    if (automatic) return;
  }
  window.location.reload();
}

export function AppUpdate() {
  const { pathname } = useLocation();
  const { t } = useTranslation();
  const [available, setAvailable] = useState("");
  const [later, setLater] = useState("");
  const [seconds, setSeconds] = useState(0);
  const home = pathname === "/" || pathname === "/main";
  const safe = home || pathname === "/puzzles";
  const show = safe && available !== "" && available !== later;

  useEffect(() => {
    const current = document.querySelector<HTMLMetaElement>('meta[name="chesson-build"]')?.content;
    if (!current) return; // Local dev server
    let request: AbortController | undefined;

    async function check() {
      if (document.hidden || !navigator.onLine || request) return;
      const controller = new AbortController();
      request = controller;
      const timeout = window.setTimeout(() => controller.abort(), 8000);
      try {
        const response = await fetch("/version.json", {
          cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer",
          redirect: "error", signal: controller.signal,
        });
        if (!response.ok) return;
        const { buildId } = await response.json();
        if (!controller.signal.aborted && typeof buildId === "string" && /^[a-f0-9]{24}$/.test(buildId)) {
          setAvailable(buildId === current ? "" : buildId);
        }
      } catch {
        // A temporary network error or a server mid-deploy is not an update.
      } finally {
        window.clearTimeout(timeout);
        if (request === controller) request = undefined;
      }
    }

    function pause() {
      request?.abort();
      request = undefined;
      setAvailable("");
    }
    function onVisibility() {
      if (document.hidden) pause();
      else {
        setLater("");
        void check();
      }
    }
    function onPageShow(event: PageTransitionEvent) {
      if (event.persisted) void check();
    }

    void check();
    const timer = window.setInterval(check, 5 * 60_000);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", check);
    window.addEventListener("offline", pause);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      request?.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", check);
      window.removeEventListener("offline", pause);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, []);

  useEffect(() => {
    setSeconds(0);
    if (!show || !home || !canAutoUpdate()) return;
    if (document.querySelector('dialog[open], [aria-modal="true"]')) return;
    const deadline = Date.now() + 12_000;
    setSeconds(12);
    const timer = window.setInterval(() => {
      const remaining = Math.ceil((deadline - Date.now()) / 1000);
      if (remaining > 0) {
        setSeconds(remaining);
        return;
      }
      cancel();
      if (window.location.pathname !== pathname || !document.querySelector("[data-idle-home]")) return;
      if (document.querySelector('dialog[open], [aria-modal="true"]')) return;
      if (canAutoUpdate()) reload(true);
    }, 1000);
    function cancel() {
      window.clearInterval(timer);
      setSeconds(0);
    }
    window.addEventListener("pointerdown", cancel, true);
    window.addEventListener("keydown", cancel, true);
    window.addEventListener("wheel", cancel, true);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("pointerdown", cancel, true);
      window.removeEventListener("keydown", cancel, true);
      window.removeEventListener("wheel", cancel, true);
    };
  }, [show, home, pathname, available]);

  if (!show) return null;
  return (
    <aside data-app-update className="fixed inset-x-3 bottom-[max(12px,env(safe-area-inset-bottom))] z-50 mx-auto flex max-w-md flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-300/40 bg-[#19192b] p-4 text-white shadow-2xl">
      <div>
        <p role="status" className="text-sm font-semibold">{t("update.ready")}</p>
        <p className="mt-1 text-xs text-indigo-200 tabular-nums">
          {seconds > 0 ? t("update.countdown", { seconds }) : t("update.hint")}
        </p>
      </div>
      <div className="ml-auto flex items-center gap-3 text-sm font-medium">
        <button type="button" className="cursor-pointer py-2 text-white/80" onClick={() => setLater(available)}>{t("update.later")}</button>
        <button type="button" className="cursor-pointer rounded-xl bg-indigo-600 px-4 py-2.5 hover:bg-indigo-500" onClick={() => reload()}>{t("update.apply")}</button>
      </div>
    </aside>
  );
}
