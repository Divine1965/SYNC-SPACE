import api from './api.js';
import useAppStore from '../store/useAppStore.js';
import useSyncStore from '../store/useSyncStore.js';
import {
  cacheWorkspace,
  cacheWorkspaceHistory,
  cacheWorkspaceState,
  cacheWorkspaces,
  countPendingWorkspaceChanges,
  countPendingChanges,
  deleteLocalWorkspace,
  getLocalWorkspace,
  getLocalWorkspaceHistory,
  getLocalWorkspaceState,
  listLocalWorkspaces,
} from '../offline/database.js';

function currentUserId() {
  return useAppStore.getState().user?.id;
}

function canUseCachedData(error) {
  return (!error.response || error.response.status >= 500) && error.code !== 'ERR_CANCELED';
}

function reportCachedFallback(error) {
  if ((!error.response || error.response.status >= 500) && navigator.onLine) {
    const syncState = useSyncStore.getState();
    syncState.setSyncStatus({
      status: 'failed',
      error: 'SyncSpace is unreachable. Showing this device’s saved copy; synchronization will retry when the service returns.',
      hasConflict: syncState.hasConflict,
      conflictId: syncState.conflictId,
      conflictWorkspaceId: syncState.conflictWorkspaceId,
    });
  }
}

function clearRecoveredServiceError() {
  const syncState = useSyncStore.getState();
  if (!syncState.error.startsWith('SyncSpace is unreachable.')) {
    return;
  }
  syncState.setSyncStatus({
    status: 'online',
    error: '',
    hasConflict: syncState.hasConflict,
    conflictId: syncState.conflictId,
    conflictWorkspaceId: syncState.conflictWorkspaceId,
  });
}

export async function listWorkspaces() {
  const userId = currentUserId();
  let workspaces;
  try {
    workspaces = (await api.get('/workspaces')).data.workspaces;
  } catch (error) {
    if (userId && canUseCachedData(error)) {
      const cached = await listLocalWorkspaces(userId);
      if (cached.length) {
        reportCachedFallback(error);
        useSyncStore.getState().setPendingCount(await countPendingChanges(userId));
        return cached;
      }
    }
    throw error;
  }
  clearRecoveredServiceError();
  if (userId) {
    await cacheWorkspaces(userId, workspaces);
  }
  return workspaces;
}

export async function createWorkspace(payload) {
  return (await api.post('/workspaces', payload)).data.workspace;
}

export async function getWorkspace(workspaceId) {
  const userId = currentUserId();
  let workspace;
  try {
    workspace = (await api.get(`/workspaces/${workspaceId}`)).data.workspace;
  } catch (error) {
    if (userId && canUseCachedData(error)) {
      const cached = await getLocalWorkspace(userId, workspaceId);
      if (cached) {
        reportCachedFallback(error);
        return cached;
      }
    }
    throw error;
  }
  clearRecoveredServiceError();
  return userId ? cacheWorkspace(userId, workspace) : workspace;
}

export async function updateWorkspace(workspaceId, payload) {
  const workspace = (await api.patch(`/workspaces/${workspaceId}`, payload)).data.workspace;
  const userId = currentUserId();
  return userId ? cacheWorkspace(userId, workspace) : workspace;
}

export async function deleteWorkspace(workspaceId) {
  const userId = currentUserId();
  if (userId && await countPendingWorkspaceChanges(userId, workspaceId)) {
    throw new Error('Sync or discard pending workspace changes before deleting it.');
  }
  const response = (await api.delete(`/workspaces/${workspaceId}`)).data;
  if (userId) {
    await deleteLocalWorkspace(userId, workspaceId);
  }
  return response;
}

export async function getWorkspaceState(workspaceId) {
  const userId = currentUserId();
  let response;
  try {
    response = (await api.get(`/workspaces/${workspaceId}/state`)).data;
  } catch (error) {
    if (userId && canUseCachedData(error)) {
      const cached = await getLocalWorkspaceState(userId, workspaceId);
      if (cached) {
        reportCachedFallback(error);
        useSyncStore.getState().setPendingCount(await countPendingChanges(userId));
        return {
          workspaceId,
          revision: cached.serverRevision,
          state: cached.state,
          updatedAt: cached.lastSyncedAt,
          lastLocalSavedAt: cached.lastLocalSavedAt ?? cached.updatedAt,
          localRevision: cached.localRevision,
          lastSyncedAt: cached.lastSyncedAt,
          pendingCount: cached.pendingCount,
        };
      }
      if (await getLocalWorkspace(userId, workspaceId)) {
        reportCachedFallback(error);
        return {
          workspaceId,
          revision: 0,
          state: null,
          updatedAt: null,
          localRevision: 0,
          lastSyncedAt: null,
          pendingCount: 0,
        };
      }
    }
    throw error;
  }
  clearRecoveredServiceError();
  if (!userId) {
    return response;
  }
  const cached = await cacheWorkspaceState(userId, workspaceId, response);
  useSyncStore.getState().setPendingCount(await countPendingChanges(userId));
  return {
    ...response,
    revision: cached.serverRevision,
    state: cached.state,
    localRevision: cached.localRevision,
    lastSyncedAt: cached.lastSyncedAt,
    lastLocalSavedAt: cached.lastLocalSavedAt ?? cached.updatedAt,
    pendingCount: cached.pendingCount,
  };
}

export async function saveWorkspaceState(workspaceId, payload) {
  return (await api.put(`/workspaces/${workspaceId}/state`, payload)).data;
}

export async function getWorkspaceHistory(workspaceId) {
  const userId = currentUserId();
  try {
    const { current, snapshots } = (await api.get(`/workspaces/${workspaceId}/history`)).data;
    clearRecoveredServiceError();
    const versions = current ? [current, ...snapshots] : snapshots;
    if (userId) {
      await cacheWorkspaceHistory(userId, workspaceId, versions);
    }
    return versions;
  } catch (error) {
    if (userId && canUseCachedData(error)) {
      const cached = await getLocalWorkspaceHistory(userId, workspaceId);
      if (cached.length) {
        reportCachedFallback(error);
        return cached;
      }
    }
    throw error;
  }
}

export async function getWorkspaceConflict(workspaceId, conflictId) {
  return (await api.get(`/workspaces/${workspaceId}/conflicts/${conflictId}`)).data.conflict;
}

export async function resolveWorkspaceConflict(workspaceId, conflictId, payload) {
  return (await api.post(`/workspaces/${workspaceId}/conflicts/${conflictId}/resolve`, payload)).data;
}

export async function listDevices() {
  return (await api.get('/devices')).data.devices;
}
