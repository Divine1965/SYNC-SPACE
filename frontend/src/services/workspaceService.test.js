import { beforeEach, describe, expect, it, vi } from 'vitest';
import api from './api.js';
import {
  cacheWorkspace,
  cacheWorkspaceHistory,
  cacheWorkspaceState,
  getLocalWorkspaceHistory,
  offlineDb,
  saveLocalWorkspaceState,
} from '../offline/database.js';
import useAppStore from '../store/useAppStore.js';
import useSyncStore from '../store/useSyncStore.js';
import {
  getWorkspaceState,
  getWorkspaceHistory,
  listWorkspaces,
} from './workspaceService.js';

vi.mock('./api.js', () => ({
  default: {
    delete: vi.fn(),
    get: vi.fn(),
    patch: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
  },
}));

const userId = 'service-user';
const workspace = {
  id: 'service-workspace',
  name: 'Research',
  description: '',
  updatedAt: '2026-12-01T10:00:00.000Z',
};
const serverState = {
  workspaceId: workspace.id,
  workspaceTitle: workspace.name,
  currentSection: 'document',
  documentContent: 'Server copy',
  scrollPosition: 0,
  selectedItem: null,
  sidebarOpen: true,
  openPanel: 'details',
  notes: [],
  tasks: [],
  lastUpdatedAt: '2026-12-01T10:00:00.000Z',
};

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
  useAppStore.setState({ user: { id: userId, name: 'Offline User', email: 'offline@example.com' } });
  vi.clearAllMocks();
});

describe('workspace offline fallback', () => {
  it('returns cached workspaces after a network failure', async () => {
    await cacheWorkspace(userId, workspace);
    api.get.mockRejectedValueOnce(new Error('Network unavailable'));

    await expect(listWorkspaces()).resolves.toMatchObject([{ id: workspace.id, name: workspace.name }]);
  });

  it('keeps pending local edits when a remote state refresh succeeds', async () => {
    await cacheWorkspace(userId, workspace);
    await cacheWorkspaceState(userId, workspace.id, {
      workspaceId: workspace.id,
      revision: 3,
      state: serverState,
      updatedAt: '2026-12-01T10:00:00.000Z',
    });
    const localState = { ...serverState, documentContent: 'Offline draft' };
    await saveLocalWorkspaceState(userId, workspace.id, localState);
    api.get.mockResolvedValueOnce({
      data: {
        workspaceId: workspace.id,
        revision: 4,
        state: { ...serverState, documentContent: 'Another device' },
        updatedAt: '2026-12-02T10:00:00.000Z',
      },
    });
    await expect(getWorkspaceState(workspace.id)).resolves.toMatchObject({
      revision: 3,
      localRevision: 1,
      state: { documentContent: 'Offline draft' },
      pendingCount: 1,
    });
  });

  it('restores complete locally saved editor context when the API is unavailable', async () => {
    await cacheWorkspace(userId, workspace);
    await cacheWorkspaceState(userId, workspace.id, {
      workspaceId: workspace.id,
      revision: 3,
      state: serverState,
      updatedAt: '2026-12-01T10:00:00.000Z',
    });
    const recoverableState = {
      ...serverState,
      currentSection: 'tasks',
      documentContent: 'Last local draft',
      scrollPosition: 375,
      selectedItem: 'task-8',
      sidebarOpen: false,
      openPanel: 'history',
      tasks: [{ id: 'task-8', text: 'Continue after restart', completed: false }],
    };
    await saveLocalWorkspaceState(userId, workspace.id, recoverableState);
    api.get.mockRejectedValueOnce({ code: 'ERR_NETWORK' });

    await expect(getWorkspaceState(workspace.id)).resolves.toMatchObject({
      state: recoverableState,
      revision: 3,
      localRevision: 1,
      pendingCount: 1,
      lastLocalSavedAt: expect.any(String),
    });
  });

  it('uses cached version history when the backend is unavailable', async () => {
    const versions = [
      { id: 'current-3', revision: 3, state: serverState, current: true },
      { id: 'snapshot-2', revision: 2, state: { ...serverState, documentContent: 'Earlier copy' } },
    ];
    await cacheWorkspaceHistory(userId, workspace.id, versions);
    api.get.mockRejectedValueOnce({ response: { status: 503 } });

    await expect(getWorkspaceHistory(workspace.id)).resolves.toMatchObject(versions);
    expect(await getLocalWorkspaceHistory(userId, workspace.id)).toMatchObject(versions);
    expect(useSyncStore.getState().status).toBe('failed');
    expect(useSyncStore.getState().error).toContain('Showing this device');
  });

  it('does not expose cached workspace state after an unauthorized response', async () => {
    await cacheWorkspace(userId, workspace);
    await cacheWorkspaceState(userId, workspace.id, {
      workspaceId: workspace.id,
      revision: 3,
      state: serverState,
      updatedAt: '2026-12-01T10:00:00.000Z',
    });
    api.get.mockRejectedValueOnce({ response: { status: 401 } });

    await expect(getWorkspaceState(workspace.id)).rejects.toMatchObject({
      response: { status: 401 },
    });
  });
});
