if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/clock-sw.js', { updateViaCache: 'none' })
    .catch(error => console.warn('Offline clock unavailable', error));
}
