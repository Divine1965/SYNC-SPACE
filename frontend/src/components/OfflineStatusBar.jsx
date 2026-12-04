import { AlertCircle, CheckCircle2, LoaderCircle, RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { Link } from 'react-router-dom';
import useAppStore from '../store/useAppStore.js';
import useSyncStore from '../store/useSyncStore.js';
import { syncPendingChanges } from '../offline/syncService.js';

function getStatusLabel(isOnline, status) {
  if (!isOnline) {
    return 'Offline';
  }
  return {
    failed: 'Sync Failed',
    online: 'Online',
    synced: 'Synced',
    syncing: 'Syncing',
  }[status] ?? 'Online';
}

export default function OfflineStatusBar({ compact = false, onResolveConflict, workspaceId }) {
  const user = useAppStore((state) => state.user);
  const {
    error,
    conflictWorkspaceId,
    hasConflict,
    isOnline,
    lastSyncedAt,
    pendingCount,
    realtimeStatus,
    status,
  } = useSyncStore();

  if (!user) {
    return null;
  }

  const label = getStatusLabel(isOnline, status);
  const conflictIsCurrent = hasConflict
    && (!workspaceId || !conflictWorkspaceId || conflictWorkspaceId === workspaceId);
  const liveLabel = realtimeStatus === 'connected'
    ? 'connected'
    : realtimeStatus === 'connecting'
      ? 'connecting'
      : 'reconnecting';
  const Icon = !isOnline
    ? WifiOff
    : status === 'syncing'
      ? LoaderCircle
      : status === 'failed'
        ? AlertCircle
        : status === 'synced'
          ? CheckCircle2
          : Wifi;
  const canRetry = !hasConflict && isOnline && pendingCount > 0 && status !== 'syncing';

  return (
    <section
      className={`sync-status-bar${compact ? ' sync-status-compact' : ''} sync-status-${!isOnline ? 'offline' : status}`}
      aria-label="Synchronization status"
      aria-live="polite"
    >
      <Icon className={status === 'syncing' ? 'sync-status-spinner' : ''} size={16} aria-hidden="true" />
      <strong>{label}</strong>
      <span className="sync-status-message">
        {!isOnline
          ? 'Edits are saved on this device and will sync when you reconnect.'
          : status === 'failed'
            ? error || 'Your local changes are safe; synchronization needs attention.'
            : pendingCount
              ? `${pendingCount} change${pendingCount === 1 ? '' : 's'} waiting to sync.`
              : status === 'synced'
                ? `All changes synced${lastSyncedAt ? ` at ${new Date(lastSyncedAt).toLocaleTimeString()}` : ''}.`
                : 'Connected to SyncSpace.'}
      </span>
      <span className={`sync-status-live sync-status-live-${realtimeStatus}`}>
        Live updates {liveLabel}
      </span>
      {conflictIsCurrent && onResolveConflict && (
        <button className="sync-status-retry" type="button" onClick={onResolveConflict}>
          Review conflict
        </button>
      )}
      {hasConflict && !onResolveConflict && conflictWorkspaceId && (
        <Link className="sync-status-retry" to={`/workspace/${conflictWorkspaceId}`}>
          Review conflict
        </Link>
      )}
      {canRetry && (
        <button
          className="sync-status-retry"
          type="button"
          onClick={() => syncPendingChanges(user.id, { manual: true })}
        >
          <RefreshCw size={13} />
          {status === 'failed' ? 'Retry sync' : 'Sync now'}
        </button>
      )}
    </section>
  );
}
