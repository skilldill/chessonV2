import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import "./install-app.css";

interface InstallPrompt extends Event {
  prompt(): Promise<unknown>;
}

type Platform = "ios" | "android";
type InstallOffer = { platform: Platform | null; install: (() => void) | null };
const InstallContext = createContext<InstallOffer | null>(null);
const reminderKey = "chesson:install-reminder";
const week = 7 * 24 * 60 * 60 * 1000;
let shownThisVisit = false;

function canRemind() {
  if (shownThisVisit) return false;
  try {
    return Date.now() >= Number(localStorage.getItem(reminderKey));
  } catch {
    return true;
  }
}

export function deferInstallReminder() {
  shownThisVisit = true;
}

function rememberOffer() {
  deferInstallReminder();
  try {
    localStorage.setItem(reminderKey, String(Date.now() + week));
  } catch {
    // The in-memory flag still prevents repeats when storage is disabled.
  }
}

// The browser can offer installation while a different screen is open.
export function InstallProvider({ children }: { children: ReactNode }) {
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [platform, setPlatform] = useState<Platform | null>(null);

  useEffect(() => {
    if (!window.isSecureContext || window.matchMedia("(display-mode: standalone)").matches ||
        (navigator as Navigator & { standalone?: boolean }).standalone) return;

    if (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) setPlatform("ios");
    else if (/Android/.test(navigator.userAgent)) setPlatform("android");

    function offer(event: Event) {
      event.preventDefault();
      setPrompt(event as InstallPrompt);
    }
    function installed() {
      rememberOffer();
      setPrompt(null);
      setPlatform(null);
    }
    window.addEventListener("beforeinstallprompt", offer);
    window.addEventListener("appinstalled", installed);
    return () => {
      window.removeEventListener("beforeinstallprompt", offer);
      window.removeEventListener("appinstalled", installed);
    };
  }, []);

  function install() {
    if (!prompt) return;
    rememberOffer();
    setPrompt(null);
    void prompt.prompt().catch(() => {
      // The one-use prompt expired. The manual steps remain available.
    });
  }

  return (
    <InstallContext.Provider value={platform || prompt ? { platform, install: prompt ? install : null } : null}>
      {children}
    </InstallContext.Provider>
  );
}

export function InstallAppButton() {
  const offer = useContext(InstallContext);
  return offer && <HomeInstall {...offer} />;
}

function HomeInstall({ platform, install }: InstallOffer) {
  const { t } = useTranslation();
  const sheet = useRef<HTMLDialogElement>(null);
  const dragStart = useRef(0);
  const [copy, setCopy] = useState<"copied" | "manual">();
  const link = window.location.origin + "/";

  function openSheet() {
    const dialog = sheet.current;
    if (!dialog || dialog.open) return;
    setCopy(undefined);
    dialog.showModal();
    dialog.querySelector("h2")?.focus({ preventScroll: true });
    rememberOffer();
  }

  useEffect(() => {
    if (!platform || !canRemind()) return;
    const timer = window.setTimeout(() => {
      if (document.hidden || !canRemind() || !["/", "/main"].includes(location.pathname)) return;
      if (!document.querySelector("[data-idle-home]") ||
          document.querySelector('dialog[open], [aria-modal="true"], [data-app-update]')) return;
      openSheet();
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [platform]);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link);
      setCopy("copied");
    } catch {
      setCopy("manual");
    }
  }

  return <>
    <button type="button" onClick={install ?? openSheet} className="mx-auto flex min-h-11 items-center gap-2 rounded-xl border border-indigo-300/30 bg-indigo-400/10 px-4 text-sm font-semibold text-indigo-100 active:bg-indigo-400/20">
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 3v12m-5-5 5 5 5-5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
      </svg>
      {t("install.title")}
    </button>
    <dialog ref={sheet} className="install-sheet" aria-labelledby="install-title" aria-describedby="install-info"
      onClick={event => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}>
      <div className="px-5">
        <div className="flex h-8 touch-none items-center justify-center" aria-hidden="true"
          onPointerDown={event => {
            dragStart.current = event.clientY;
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerUp={event => {
            if (event.clientY - dragStart.current > 48) sheet.current?.close();
          }}>
          <span className="h-[5px] w-10 rounded-full bg-white/25" />
        </div>
        <button type="button" aria-label={t("common.close")} onClick={() => sheet.current?.close()}
          className="absolute top-3 right-3 grid size-11 place-items-center rounded-full text-white/75">
          <svg aria-hidden="true" className="size-8 rounded-full bg-white/10 p-2" viewBox="0 0 16 16" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="m3 3 10 10M13 3 3 13" />
          </svg>
        </button>
        <img src="/icons/chesson-180.png" alt="" className="mx-auto size-16 rounded-2xl shadow-lg" />
        <h2 id="install-title" tabIndex={-1} className="mt-4 text-center text-[22px] leading-tight font-bold text-balance outline-none">{t("install.heading")}</h2>
        <p id="install-info" className="mt-2 text-center text-sm text-balance text-white/70">{t("install.description")}</p>
        {!install && <ol className="mt-5 divide-y divide-white/10 rounded-2xl bg-white/[0.06] px-4 text-sm leading-5">
          <li className="flex items-center gap-3 py-3">
            <svg aria-hidden="true" className="size-6 shrink-0 text-indigo-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              {platform === "ios" ? <path d="M12 15V2m-4 4 4-4 4 4M8 10H5v11h14V10h-3" /> : <path d="M12 5h.01M12 12h.01M12 19h.01" strokeWidth="4" />}
            </svg>
            {t(platform === "ios" ? "install.share" : "install.menu")}
          </li>
          <li className="flex items-center gap-3 py-3">
            <svg aria-hidden="true" className="size-6 shrink-0 text-indigo-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <rect x="3" y="3" width="18" height="18" rx="4" />
              <path d="M12 8v8M8 12h8" />
            </svg>
            {t(platform === "ios" ? "install.addIos" : "install.addAndroid")}
          </li>
        </ol>}
        <button type="button" className="mt-5 min-h-12 w-full rounded-2xl bg-indigo-600 px-4 font-semibold active:bg-indigo-500"
          onClick={() => {
            sheet.current?.close();
            install?.();
          }}>
          {t(install ? "install.title" : "install.done")}
        </button>
        <button type="button" onClick={copyLink} className="mt-1 flex min-h-11 w-full items-center justify-center gap-2 text-sm font-semibold text-indigo-200">
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M10 14l4-4M7 11l-2 2a4.25 4.25 0 0 0 6 6l2-2M11 7l2-2a4.25 4.25 0 0 1 6 6l-2 2" />
          </svg>
          <span aria-live="polite">{t(copy === "copied" ? "share.linkCopied" : "share.copyLink")}</span>
        </button>
        {copy === "manual" && <input readOnly aria-label={t("share.copyLink")} value={link}
          className="w-full select-text rounded-xl bg-black/30 p-3" onFocus={event => event.currentTarget.select()}
          onClick={event => event.currentTarget.select()} />}
      </div>
    </dialog>
  </>;
}
