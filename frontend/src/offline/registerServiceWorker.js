export async function registerServiceWorker() {
  if (import.meta.env.DEV || !('serviceWorker' in navigator)) {
    return null;
  }
  try {
    return await navigator.serviceWorker.register('/sw.js');
  } catch (error) {
    console.error('SyncSpace service worker registration failed.', error);
    return null;
  }
}
