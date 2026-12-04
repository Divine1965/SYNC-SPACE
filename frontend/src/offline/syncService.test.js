import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cacheWorkspace,
  cacheWorkspaceState,
  countPendingChanges,
  getLocalWorkspaceState,
  getPendingChanges,
  offlineDb,
  saveLocalWorkspaceState,
  updatePendingChange,
} from './database.js';
import * as database from './database.js';
import { syncPendingChanges } from './syncService.js';
import { saveWorkspaceState, updateWorkspace } from '../services/workspaceService.js';
import useSyncStore from '../store/useSyncStore.js';

vi.mock('../services/workspaceService.js', () => ({
  saveWorkspaceState: vi.fn(),
  updateWorkspace: vi.fn(),
}));

function makeState(workspaceId, content, workspaceTitle) {
  return {
    workspaceId,
    workspaceTitle,
    currentSection: 'document',
    documentContent: content,
    scrollPosition: 0,
    selectedItem: null,
    sidebarOpen: true,
    openPanel: 'details',
    notes: [],
    tasks: [],
    lastUpdatedAt: new Date().toISOString(),
  };
}

async function seed(userId, workspaceId) {
  const workspace = {
    id: workspaceId,
    name: 'Research',
    description: '',
    updatedAt: '2026-12-01T10:00:00.000Z',
  };
  await cacheWorkspace(userId, workspace);
  await cacheWorkspaceState(userId, workspaceId, {
    workspaceId,
    revision: 2,
    state: makeState(workspaceId, 'Server copy', workspace.name),
    updatedAt: '2026-12-01T10:00:00.000Z',
  });
  return workspace;
}

beforeEach(async () => {
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
  await offlineDb.transaction(
    'rw',
    offlineDb.workspaces,
    offlineDb.workspaceStates,
    offlineDb.pendingChanges,
    offlineDb.workspaceHistory,
    offlineDb.recoverySessions,
    async () => {
      await Promise.all([
        offlineDb.workspaces.clear(),
        offlineDb.workspaceStates.clear(),
        offlineDb.pendingChanges.clear(),
        offlineDb.workspaceHistory.clear(),
        offlineDb.recoverySessions.clear(),
      ]);
    },
  );
  useSyncStore.setState({
    isOnline: true,
    status: 'online',
    pendingCount: 0,
    lastSyncedAt: null,
    error: '',
    hasConflict: false,
  });
  vi.clearAllMocks();
  saveWorkspaceState.mockImplementation(async (_workspaceId, payload) => ({
    revision: payload.revision + 1,
    updatedAt: new Date().toISOString(),
  }));
  updateWorkspace.mockResolvedValue({});
});

afterEach(() => {
  vi.useRealTimers();
});

describe('offline synchronization queue', () => {
  it('starts another sync when changes arrive during an active empty-queue check', async () => {
    const userId = 'overlapping-sync-user';
    const workspaceId = 'overlapping-sync-workspace';
    await seed(userId, workspaceId);

    let releaseRead;
    let signalReadStarted;
    const readGate = new Promise((resolve) => {
      releaseRead = resolve;
    });
    const readStarted = new Promise((resolve) => {
      signalReadStarted = resolve;
    });
    const pendingRead = vi.spyOn(database, 'getPendingChanges')
      .mockImplementationOnce(async () => {
        signalReadStarted();
        await readGate;
        return [];
      });

    try {
      const firstSync = syncPendingChanges(userId);
      await readStarted;
      await saveLocalWorkspaceState(userId, workspaceId, makeState(workspaceId, 'Arrived during sync', 'Research'));
      const overlappingSync = syncPendingChanges(userId);
      releaseRead();

      await Promise.all([firstSync, overlappingSync]);

      expect(saveWorkspaceState).toHaveBeenCalledTimes(1);
      expect(await countPendingChanges(userId)).toBe(0);
    } finally {
      releaseRead();
      pendingRead.mockRestore();
    }
  });

  it('sends pending states in order and advances each server revision', async () => {
    const userId = 'ordered-user';
    const workspaceId = 'ordered-workspace';
    await seed(userId, workspaceId);

    await saveLocalWorkspaceState(userId, workspaceId, makeState(workspaceId, 'First edit', 'Research'));
    const firstOperation = (await getPendingChanges(userId))[0];
    await updatePendingChange(firstOperation.sequence, { sending: true });
    await saveLocalWorkspaceState(userId, workspaceId, makeState(workspaceId, 'Second edit', 'Research'));

    const result = await syncPendingChanges(userId);
    const finalState = await getLocalWorkspaceState(userId, workspaceId);

    expect(result).toEqual({ synced: true, pendingCount: 0 });
    expect(saveWorkspaceState).toHaveBeenCalledTimes(2);
    expect(saveWorkspaceState.mock.calls.map(([, payload]) => payload.revision)).toEqual([2, 3]);
    expect(saveWorkspaceState.mock.calls[0][1].operationId)
      .not.toBe(saveWorkspaceState.mock.calls[1][1].operationId);
    expect(finalState).toMatchObject({
      serverRevision: 4,
      localRevision: 2,
      state: { documentContent: 'Second edit' },
      pendingCount: 0,
    });
    expect(await countPendingChanges(userId)).toBe(0);
    expect(useSyncStore.getState().status).toBe('synced');
  });

  it('retries temporary failures a bounded number of times without deleting pending work', async () => {
    const userId = 'retry-user';
    const workspaceId = 'retry-workspace';
    await seed(userId, workspaceId);
    await saveLocalWorkspaceState(userId, workspaceId, makeState(workspaceId, 'Keep retrying', 'Research'));
    saveWorkspaceState
      .mockRejectedValueOnce(new Error('Network unavailable'))
      .mockRejectedValueOnce(new Error('Network unavailable'))
      .mockRejectedValueOnce(new Error('Network unavailable'));

    await syncPendingChanges(userId);
    await new Promise((resolve) => setTimeout(resolve, 2400));

    const pending = await getPendingChanges(userId);
    expect(saveWorkspaceState).toHaveBeenCalledTimes(3);
    expect(pending).toHaveLength(1);
    expect(pending[0].attempts).toBe(3);
    expect(useSyncStore.getState().status).toBe('failed');
  });

  it('preserves conflicts for explicit resolution instead of rebasing automatically', async () => {
    const userId = 'conflict-user';
    const workspaceId = 'conflict-workspace';
    await seed(userId, workspaceId);
    await saveLocalWorkspaceState(userId, workspaceId, makeState(workspaceId, 'Local wins after confirmation', 'Research'));
    saveWorkspaceState.mockRejectedValueOnce({
      response: {
        status: 409,
        data: { details: { currentRevision: 7, conflictId: 'conflict-123' }, message: 'Revision conflict.' },
      },
    });

    await syncPendingChanges(userId);
    expect(useSyncStore.getState().hasConflict).toBe(true);
    expect(useSyncStore.getState().conflictId).toBe('conflict-123');
    expect(await countPendingChanges(userId)).toBe(1);

    await syncPendingChanges(userId, { manual: true });
    expect(saveWorkspaceState).toHaveBeenCalledTimes(1);
    expect((await getPendingChanges(userId))[0]).toMatchObject({
      conflictId: 'conflict-123',
      conflictRevision: 7,
      state: { documentContent: 'Local wins after confirmation' },
    });
  });

  it('keeps edits queued and does not retry when authentication has expired', async () => {
    const userId = 'expired-user';
    const workspaceId = 'expired-workspace';
    await seed(userId, workspaceId);
    await saveLocalWorkspaceState(userId, workspaceId, makeState(workspaceId, 'Still local', 'Research'));
    saveWorkspaceState.mockRejectedValueOnce({
      response: { status: 401, data: { message: 'Session expired.' } },
    });

    await syncPendingChanges(userId);

    expect(await countPendingChanges(userId)).toBe(1);
    expect(useSyncStore.getState().error).toContain('Sign in again');
    expect((await getPendingChanges(userId))[0].attempts).toBe(1);
  });
});
