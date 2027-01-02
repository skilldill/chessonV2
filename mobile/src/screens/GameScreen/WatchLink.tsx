import { ShareWithFriend } from "../../friends/FriendTools";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

export function WatchLink({ roomId }: { roomId: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timeout = window.setTimeout(() => setCopied(false), 2200);
    return () => window.clearTimeout(timeout);
  }, [copied]);

  const copy = async () => {
    const url = new URL("/game/" + encodeURIComponent(roomId) + "?watch=1", window.location.origin);
    try {
      await navigator.clipboard.writeText(url.href);
      setCopied(true);
    } catch {
      window.prompt(t("watch.copy"), url.href);
    }
  };

  return (
    <div className="absolute left-3 top-1/2 z-10 -translate-y-1/2 flex items-center gap-2">
      <button type="button" onClick={copy} aria-label={t("watch.copy")} title={t("watch.copy")}
        className="flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 text-sm text-white/85 hover:bg-white/10">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="20" height="20" aria-hidden="true">
          {copied ? <path d="m4 12 5 5L20 6" /> : <><path d="M2 12Q12 -4 22 12Q12 28 2 12Z" /><circle cx="12" cy="12" r="3" /></>}
        </svg>
        <span className="hidden sm:inline" aria-live="polite">{t(copied ? "share.linkCopied" : "watch.copy")}</span>
        {copied && <span role="status" className="absolute bottom-12 left-0 whitespace-nowrap rounded-lg bg-zinc-800 p-2 sm:hidden">{t("share.linkCopied")}</span>}
      </button>
      <ShareWithFriend compact kind="watch" target={roomId} label={t("friends.shareWatch")} />
    </div>
  );
}
