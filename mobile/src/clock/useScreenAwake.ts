import { useEffect } from 'react';

// Stop retrying persistent refusals (e.g. low battery) until the next interaction or return.
const retryDelays = [1000, 4000, 15000];

export function useScreenAwake(running: boolean) {
  useEffect(() => {
    if (!running || !navigator.wakeLock) return;

    let lock: WakeLockSentinel | undefined;
    let pending = false;
    let suspended = false;
    let attempts = 0;
    let retry: number | undefined;
    const visible = () => !suspended && !document.hidden;

    function retryLater() {
      if (!visible() || attempts >= retryDelays.length) return;
      retry = window.setTimeout(acquire, retryDelays[attempts++]);
    }

    async function acquire() {
      if (!visible() || pending || (lock && !lock.released)) return;
      window.clearTimeout(retry);
      pending = true;
      try {
        const next = await navigator.wakeLock.request('screen');
        // A pause, expiry or pagehide may have occurred while the request was pending.
        if (!visible()) {
          void next.release().catch(() => {});
          return;
        }
        if (next.released) return retryLater();
        lock = next;
        const acquiredAt = Date.now();
        next.addEventListener('release', () => {
          if (lock !== next) return;
          lock = undefined;
          // A stable lock gets a fresh retry budget. Avoid looping on immediate revocation.
          if (Date.now() - acquiredAt >= 10000) attempts = 0;
          retryLater();
        }, { once: true });
      } catch {
        retryLater();
      } finally {
        pending = false;
      }
    }

    function suspend() {
      suspended = true;
      window.clearTimeout(retry);
      const previous = lock;
      lock = undefined;
      if (previous && !previous.released) void previous.release().catch(() => {});
    }

    function resume() {
      suspended = false;
      attempts = 0;
      void acquire();
    }

    function onInteraction() {
      if (attempts >= retryDelays.length && visible()) resume();
    }

    function visibilityChanged() {
      if (document.hidden) suspend();
      else resume();
    }

    void acquire();
    document.addEventListener('visibilitychange', visibilityChanged);
    window.addEventListener('pagehide', suspend);
    window.addEventListener('pageshow', resume);
    window.addEventListener('focus', resume);
    window.addEventListener('pointerup', onInteraction);
    return () => {
      document.removeEventListener('visibilitychange', visibilityChanged);
      window.removeEventListener('pagehide', suspend);
      window.removeEventListener('pageshow', resume);
      window.removeEventListener('focus', resume);
      window.removeEventListener('pointerup', onInteraction);
      suspend();
    };
  }, [running]);
}
