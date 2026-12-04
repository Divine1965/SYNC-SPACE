import {
  acknowledgePendingChange,
  countPendingChanges,
  getLocalWorkspaceState,
  getPendingChanges,
  updatePendingChange,
} from './database.js';
import { saveWorkspaceState, updateWorkspace } from '../services/workspaceService.js';
import useSyncStore from '../store/useSyncStore.js';

const MAX_AUTOMATIC_ATTEMPTS = 3;
const RETRY_DELAYS = [500, 1500];
const activeSyncs = new Map();
const queuedSyncRequests = new Map();
const retryTimers = new Map();

function isTemporaryFailure(error) {
  const status = error.response?.status;
  return !status || status === 408 || status === 429 || status >= 500;
}

function scheduleRetry(userId, attempt) {
  if (attempt >= MAX_AUTOMATIC_ATTEMPTS || retryTimers.has(userId)) {
    return;
  }
  const delay = RETRY_DELAYS[attempt - 1] ?? RETRY_DELAYS.at(-1);
  const timer = setTimeout(() => {
    retryTimers.delete(userId);
    void syncPendingChanges(userId);
  }, delay);
  retryTimers.set(userId, timer);
}

async function performSync(userId, { manual }) {
  const syncStore = useSyncStore.getState();
  if (!navigator.onLine) {
    syncStore.setOnline(false);
    return {
      synced: false,
      pendingCount: await countPendingChanges(userId),
      reason: 'offline',
    };
  }

  syncStore.setOnline(true);
  if (manual) {
    const timer = retryTimers.get(userId);
    if (timer) {
      clearTimeout(timer);
      retryTimers.delete(userId);
    }
  }

  let processedCount = 0;
  syncStore.setSyncStatus({ status: 'syncing' });
  try {
    while (navigator.onLine) {
      const operations = await getPendingChanges(userId);
      const conflictedOperations = operations.filter((pendingChange) => (
        Number.isInteger(pendingChange.conflictRevision)
      ));
      const blockedWorkspaceIds = new Set(conflictedOperations.map(({ workspaceId }) => workspaceId));
      const operation = operations.find(({ workspaceId }) => !blockedWorkspaceIds.has(workspaceId));
      if (!operation) {
        const conflictOperation = conflictedOperations[0];
        if (conflictOperation) {
          useSyncStore.getState().setPendingCount(operations.length);
          useSyncStore.getState().setSyncStatus({
            status: 'failed',
            error: 'This workspace changed on another device. Compare the versions and choose how to resolve them.',
            hasConflict: true,
            conflictId: conflictOperation.conflictId,
            conflictWorkspaceId: conflictOperation.workspaceId,
          });
          return { synced: false, pendingCount: operations.length, reason: 'failed' };
        }
        const lastSyncedAt = useSyncStore.getState().lastSyncedAt;
        useSyncStore.getState().setPendingCount(0);
        useSyncStore.getState().setSyncStatus({
          status: processedCount ? 'synced' : 'online',
          error: '',
          hasConflict: false,
          lastSyncedAt,
        });
        return { synced: true, pendingCount: 0 };
      }

      if (operation.attempts >= MAX_AUTOMATIC_ATTEMPTS && !manual) {
        useSyncStore.getState().setPendingCount(operations.length);
        useSyncStore.getState().setSyncStatus({
          status: 'failed',
          error: 'Sync paused after repeated connection failures. Retry when you are ready.',
        });
        return { synced: false, pendingCount: operations.length, reason: 'failed' };
      }
      if (manual && operation.attempts > 0) {
        await updatePendingChange(operation.sequence, { attempts: 0 });
        continue;
      }

      const stateRecord = await getLocalWorkspaceState(userId, operation.workspaceId);
      const revision = stateRecord?.serverRevision ?? 0;
      await updatePendingChange(operation.sequence, { sending: true });
      const sendingOperation = (await getPendingChanges(userId))
        .find((pendingChange) => pendingChange.sequence === operation.sequence);
      if (!sendingOperation) {
        continue;
      }

      try {
        const saved = await saveWorkspaceState(sendingOperation.workspaceId, {
          revision,
          state: sendingOperation.state,
          operationId: sendingOperation.operationId,
        });
        if (sendingOperation.workspaceNameChange) {
          await updateWorkspace(sendingOperation.workspaceId, { name: sendingOperation.state.workspaceTitle });
        }
        const pendingCount = await acknowledgePendingChange(sendingOperation, saved);
        useSyncStore.getState().setPendingCount(pendingCount);
        const remainingOperations = await getPendingChanges(userId);
        const remainingConflict = remainingOperations.find((change) => (
          Number.isInteger(change.conflictRevision)
        ));
        useSyncStore.getState().setSyncStatus({
          status: pendingCount ? 'syncing' : 'synced',
          error: '',
          hasConflict: Boolean(remainingConflict),
          conflictId: remainingConflict?.conflictId ?? null,
          conflictWorkspaceId: remainingConflict?.workspaceId ?? null,
          lastSyncedAt: saved.updatedAt,
        });
        processedCount += 1;
      } catch (error) {
        const pendingAttempts = sendingOperation.attempts + 1;
        const isConflict = error.response?.status === 409
          && Number.isInteger(error.response.data?.details?.currentRevision);
        const updates = {
          attempts: pendingAttempts,
          sending: false,
          lastError: error.response?.data?.message || error.message || 'Synchronization failed.',
          ...(isConflict
            ? {
              conflictRevision: error.response.data.details.currentRevision,
              conflictId: error.response.data.details.conflictId ?? null,
              conflictWorkspaceId: sendingOperation.workspaceId,
            }
            : {}),
        };
        await updatePendingChange(sendingOperation.sequence, updates);
        const pendingCount = await countPendingChanges(userId);
        useSyncStore.getState().setPendingCount(pendingCount);
        const remainingOperations = await getPendingChanges(userId);
        const pendingConflict = remainingOperations.find((change) => (
          Number.isInteger(change.conflictRevision)
        ));
        useSyncStore.getState().setSyncStatus({
          status: 'failed',
          error: isConflict
            ? 'This workspace changed on another device. Compare the versions and choose how to resolve them.'
            : error.response?.status === 401
              ? 'Your session expired. Sign in again to sync these saved changes.'
              : error.response?.data?.message || 'Sync failed. Your local changes are still saved on this device.',
          hasConflict: isConflict || Boolean(pendingConflict),
          conflictId: isConflict
            ? error.response.data.details.conflictId ?? null
            : pendingConflict?.conflictId ?? null,
          conflictWorkspaceId: isConflict
            ? sendingOperation.workspaceId
            : pendingConflict?.workspaceId ?? null,
        });

        if (isTemporaryFailure(error)) {
          scheduleRetry(userId, pendingAttempts);
        }
        if (isConflict) {
          continue;
        }
        return { synced: false, pendingCount, reason: 'failed' };
      }
    }

    useSyncStore.getState().setOnline(false);
    return {
      synced: false,
      pendingCount: await countPendingChanges(userId),
      reason: 'offline',
    };
  } catch (error) {
    const pendingCount = await countPendingChanges(userId);
    useSyncStore.getState().setPendingCount(pendingCount);
    useSyncStore.getState().setSyncStatus({
      status: 'failed',
      error: error.message || 'Sync failed. Your local changes are still saved on this device.',
    });
    return { synced: false, pendingCount, reason: 'failed' };
  }
}

export function syncPendingChanges(userId, options = {}) {
  if (!userId) {
    return Promise.resolve({ synced: false, pendingCount: 0 });
  }
  const existingSync = activeSyncs.get(userId);
  if (existingSync) {
    const queuedOptions = queuedSyncRequests.get(userId) ?? {};
    queuedSyncRequests.set(userId, {
      ...queuedOptions,
      ...options,
      manual: Boolean(queuedOptions.manual || options.manual),
    });
    return existingSync;
  }

  const runSync = async (syncOptions) => {
    let result = await performSync(userId, {
      manual: Boolean(syncOptions.manual),
    });
    while (
      queuedSyncRequests.has(userId)
      && (
        result.synced
        || (result.reason === 'offline' && navigator.onLine)
        || queuedSyncRequests.get(userId).manual
      )
    ) {
      const nextOptions = queuedSyncRequests.get(userId);
      queuedSyncRequests.delete(userId);
      result = await performSync(userId, {
        manual: Boolean(nextOptions.manual),
      });
    }
    return result;
  };
  const syncPromise = runSync(options).finally(() => {
    if (activeSyncs.get(userId) === syncPromise) {
      activeSyncs.delete(userId);
    }
    queuedSyncRequests.delete(userId);
  });
  activeSyncs.set(userId, syncPromise);
  return syncPromise;
}
