export function setupHomeGameLinks() {
  const isMobile = () => window.innerWidth < 768 || /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
  for (const link of document.querySelectorAll<HTMLAnchorElement>('[data-home-game-mode]')) {
    const updateHost = () => {
      const url = new URL(link.href);
      url.hostname = isMobile() ? 'mobile.chesson.me' : 'game.chesson.me';
      link.href = url.href;
    };
    updateHost();
    link.addEventListener('click', () => {
      updateHost();
      if (link.dataset.homeGameMode === 'puzzles' || typeof crypto.randomUUID !== 'function') return;
      const url = new URL(link.href);
      url.searchParams.set('requestId', crypto.randomUUID());
      link.href = url.href;
    });
  }
}
