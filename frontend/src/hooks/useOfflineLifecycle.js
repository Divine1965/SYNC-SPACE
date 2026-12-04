import { useEffect } from 'react';
import { countPendingChanges } from '../offline/database.js';
import { syncPendingChanges } from '../offline/syncService.js';
import useAppStore from '../store/useAppStore.js';
import useSyncStore from '../store/useSyncStore.js';

export default function useOfflineLifecycle() {
  const userId = useAppStore((state) => state.user?.id);

  useEffect(() => {
    const syncStore = useSyncStore.getState();
    const updateNetwork = (isOnline) => {
      syncStore.setOnline(isOnline);
      if (isOnline && userId) {
        void syncPendingChanges(userId);
      }
    };
    const handleOnline = () => updateNetwork(true);
    const handleOffline = () => updateNetwork(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    updateNetwork(navigator.onLine);

    if (userId) {
      void countPendingChanges(userId)
        .then((pendingCount) => {
          useSyncStore.getState().setPendingCount(pendingCount);
          if (navigator.onLine && pendingCount) {
            return syncPendingChanges(userId);
          }
          return undefined;
        })
        .catch((error) => {
          useSyncStore.getState().setSyncStatus({
            status: 'failed',
            error: error.message || 'Could not load local synchronization data.',
          });
        });
    } else {
      useSyncStore.getState().setPendingCount(0);
    }

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [userId]);
}
