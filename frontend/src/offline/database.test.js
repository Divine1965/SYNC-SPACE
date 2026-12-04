import { beforeEach, describe, expect, it } from 'vitest';
import {
  applyConflictResolution,
  cacheWorkspaceHistory,
  cacheWorkspace,
  cacheWorkspaceState,
  clearLocalAccountData,
  countPendingChanges,
  getLocalWorkspace,
  getLocalWorkspaceHistory,
  getCurrentWorkspaceId,
  listLocalRecoveryItems,
  getLocalWorkspaceState,
  getPendingChanges,
  offlineDb,
  saveLocalWorkspaceState,
  setCurrentWorkspace,
  updatePendingChange,
} from './database.js';

const userId = 'user-a';
const workspace = {
  id: 'workspace-a',
  name: 'Research',
  description: '',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

function state(documentContent, workspaceTitle = workspace.name) {
  return {
    workspaceId: workspace.id,
    workspaceTitle,
    currentSection: 'document',
    documentContent,
    scrollPosition: 0,
    selectedItem: null,
    sidebarOpen: true,
    openPanel: 'details',
    notes: [],
    tasks: [],
    lastUpdatedAt: new Date().toISOString(),
  };
}

beforeEach(async () => {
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
  await cacheWorkspace(userId, workspace);
  await cacheWorkspaceState(userId, workspace.id, {
    workspaceId: workspace.id,
    revision: 5,
    state: state('Server copy'),
    updatedAt: '2026-12-01T10:00:00.000Z',
  });
});

describe('offline IndexedDB storage', () => {
  it('coalesces unsent edits but preserves an operation already sent to the server', async () => {
    const first = await saveLocalWorkspaceState(userId, workspace.id, state('First local edit'));
    const firstOperation = (await getPendingChanges(userId))[0];
    const second = await saveLocalWorkspaceState(userId, workspace.id, state('Latest local edit'));
    const coalesced = (await getPendingChanges(userId))[0];

    expect(first.localRevision).toBe(1);
    expect(second.localRevision).toBe(2);
    expect(coalesced.operationId).toBe(firstOperation.operationId);
    expect(coalesced.state.documentContent).toBe('Latest local edit');
    expect(await countPendingChanges(userId)).toBe(1);

    await updatePendingChange(coalesced.sequence, { sending: true });
    await saveLocalWorkspaceState(userId, workspace.id, state('Edit while syncing'));
    const operations = await getPendingChanges(userId);

    expect(operations).toHaveLength(2);
    expect(operations[1].operationId).not.toBe(operations[0].operationId);
    expect((await getLocalWorkspaceState(userId, workspace.id)).state.documentContent).toBe('Edit while syncing');
  });

  it('keeps unsynced local data when remote state is refreshed', async () => {
    await saveLocalWorkspaceState(userId, workspace.id, state('Offline draft'));

    const cached = await cacheWorkspaceState(userId, workspace.id, {
      workspaceId: workspace.id,
      revision: 6,
      state: state('Remote edit'),
      updatedAt: '2026-12-02T10:00:00.000Z',
    });

    expect(cached.serverRevision).toBe(5);
    expect(cached.state.documentContent).toBe('Offline draft');
    expect(await countPendingChanges(userId)).toBe(1);
  });

  it('requires explicit discard before clearing pending data and isolates accounts', async () => {
    await cacheWorkspace('user-b', { ...workspace, id: 'workspace-b', name: 'Private' });
    await saveLocalWorkspaceState(userId, workspace.id, state('Do not lose this'));
    await setCurrentWorkspace(userId, workspace.id);
    await cacheWorkspaceHistory(userId, workspace.id, [
      { id: 'snapshot-4', revision: 4, state: state('Private history') },
    ]);

    await expect(clearLocalAccountData(userId)).rejects.toThrow('must sync or be explicitly discarded');
    expect(await countPendingChanges(userId)).toBe(1);

    await clearLocalAccountData(userId, { discardPending: true });
    expect(await countPendingChanges(userId)).toBe(0);
    expect(await getLocalWorkspace(userId, workspace.id)).toBeUndefined();
    expect(await getCurrentWorkspaceId(userId)).toBeNull();
    expect(await getLocalWorkspaceHistory(userId, workspace.id)).toHaveLength(0);
    expect(await getLocalWorkspace('user-b', 'workspace-b')).toMatchObject({ name: 'Private' });
  });

  it('resolves a workspace queue from the authoritative server result without clearing other workspaces', async () => {
    const otherWorkspace = { ...workspace, id: 'workspace-other', name: 'Other' };
    await cacheWorkspace(userId, otherWorkspace);
    await cacheWorkspaceState(userId, otherWorkspace.id, {
      workspaceId: otherWorkspace.id,
      revision: 1,
      state: state('Other server content', 'Other'),
      updatedAt: new Date().toISOString(),
    });
    await saveLocalWorkspaceState(userId, workspace.id, state('Conflict local draft', 'Local title'));
    await saveLocalWorkspaceState(userId, otherWorkspace.id, state('Other local draft', 'Other'));

    await applyConflictResolution(userId, workspace.id, {
      workspaceId: workspace.id,
      revision: 8,
      state: state('Chosen server version', 'Server title'),
      updatedAt: '2026-12-04T10:00:00.000Z',
    });

    expect(await countPendingChanges(userId)).toBe(1);
    expect(await getLocalWorkspaceState(userId, workspace.id)).toMatchObject({
      serverRevision: 8,
      state: { documentContent: 'Chosen server version' },
      pendingCount: 0,
    });
    expect(await getLocalWorkspace(userId, workspace.id)).toMatchObject({
      name: 'Server title',
      syncedName: 'Server title',
    });
  });

  it('retains the current workspace, local context, sync time, and version list for recovery', async () => {
    const savedState = {
      ...state('Recover this draft'),
      currentSection: 'tasks',
      scrollPosition: 420,
      selectedItem: 'task-1',
      tasks: [{ id: 'task-1', text: 'Finish recovery', completed: false }],
    };
    await saveLocalWorkspaceState(userId, workspace.id, savedState);
    await setCurrentWorkspace(userId, workspace.id);
    await cacheWorkspaceHistory(userId, workspace.id, [
      { id: 'current-5', revision: 5, state: state('Server copy'), current: true },
      { id: 'snapshot-4', revision: 4, state: state('Earlier copy') },
    ]);

    expect(await getCurrentWorkspaceId(userId)).toBe(workspace.id);
    expect(await listLocalRecoveryItems(userId)).toMatchObject([{
      id: workspace.id,
      hasLocalState: true,
      state: {
        documentContent: 'Recover this draft',
        currentSection: 'tasks',
        scrollPosition: 420,
        selectedItem: 'task-1',
        tasks: [{ completed: false }],
      },
      pendingCount: 1,
      availableVersionCount: 2,
      lastSyncedAt: '2026-12-01T10:00:00.000Z',
    }]);
  });
});
