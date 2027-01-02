import magic from "../assets/pieces/magicPieces/magic-pieces.webp";
import dagestan from "../assets/pieces/dagestanPieces/dagestan-pieces.webp";

function createPieceSet(url: string) {
  let loading = false;
  let source = "";
  const listeners = new Set<() => void>();

  async function preload() {
    if (source || loading || typeof Image === "undefined") return;
    loading = true;
    let localUrl = "";
    try {
      // Share one download across all pieces, even with the HTTP cache disabled.
      const response = await fetch(url);
      if (!response.ok) return;
      localUrl = URL.createObjectURL(await response.blob());
      const image = new Image();
      image.src = localUrl;
      await image.decode();
      // One URL per theme, reused until the document is unloaded.
      source = localUrl;
    } catch {
      if (localUrl) URL.revokeObjectURL(localUrl);
      if (listeners.size && !navigator.onLine) {
        window.addEventListener("online", preload, { once: true });
      }
      return;
    } finally {
      loading = false;
    }
    listeners.forEach(notify => notify());
  }

  function subscribe(notify: () => void) {
    listeners.add(notify);
    if (listeners.size === 1) void preload();
    return () => {
      listeners.delete(notify);
      if (!listeners.size) window.removeEventListener("online", preload);
    };
  }

  return { preload, subscribe, getSource: () => source };
}

export const pieceSets = {
  magic: createPieceSet(magic),
  dagestan: createPieceSet(dagestan),
};

export function preloadPieces(theme: string) {
  if (theme === "magic" || theme === "dagestan") void pieceSets[theme].preload();
}
