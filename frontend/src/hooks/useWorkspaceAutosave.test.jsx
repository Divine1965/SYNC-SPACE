import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import useWorkspaceAutosave from './useWorkspaceAutosave.js';
import {
  cacheWorkspace,
  cacheWorkspaceState,
  countPendingChanges,
  getLocalWorkspaceState,
  getPendingChanges,
  offlineDb,
} from '../offline/database.js';
import { syncPendingChanges } from '../offline/syncService.js';

vi.mock('../offline/syncService.js', () => ({
  syncPendingChanges: vi.fn(),
}));

const userId = 'autosave-user';
const workspaceId = 'autosave-workspace';
const initialState = {
  workspaceId,
  workspaceTitle: 'Draft workspace',
  currentSection: 'document',
  documentContent: '',
  scrollPosition: 0,
  selectedItem: null,
  sidebarOpen: true,
  openPanel: 'details',
  notes: [],
  tasks: [],
  lastUpdatedAt: '2026-12-01T10:00:00.000Z',
};

function renderAutosave(state = initialState) {
  return renderHook(
    ({ currentState }) => useWorkspaceAutosave({
      userId,
      workspaceId,
      state: currentState,
      initialRevision: 4,
      enabled: true,
      debounceMs: 100_000,
    }),
    { initialProps: { currentState: state } },
  );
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
  await cacheWorkspace(userId, {
    id: workspaceId,
    name: initialState.workspaceTitle,
    description: '',
    updatedAt: '2026-12-01T10:00:00.000Z',
  });
  await cacheWorkspaceState(userId, workspaceId, {
    workspaceId,
    revision: 4,
    state: initialState,
    updatedAt: '2026-12-01T10:00:00.000Z',
  });
  vi.clearAllMocks();
});

describe('useWorkspaceAutosave', () => {
  it('persists edits locally before sync and coalesces rapid changes', async () => {
    const { result, rerender, unmount } = renderAutosave();
    const firstEdit = { ...initialState, documentContent: 'First draft' };
    act(() => rerender({ currentState: firstEdit }));
    const latestEdit = { ...firstEdit, documentContent: 'Final draft' };
    act(() => rerender({ currentState: latestEdit }));

    await waitFor(async () => {
      expect((await getLocalWorkspaceState(userId, workspaceId)).state.documentContent).toBe('Final draft');
    });
    const pending = await getPendingChanges(userId);
    expect(pending).toHaveLength(1);
    expect(pending[0].state.documentContent).toBe('Final draft');
    expect(result.current.status).toBe('saved');
    expect(result.current.revision).toBe(2);
    expect(syncPendingChanges).not.toHaveBeenCalled();

    unmount();
    const reopened = await getLocalWorkspaceState(userId, workspaceId);
    expect(reopened.state.documentContent).toBe('Final draft');
    expect(await countPendingChanges(userId)).toBe(1);
  });

  it('does not queue an API operation when state is unchanged', async () => {
    const { result } = renderAutosave();
    await act(async () => Promise.resolve());

    expect(await countPendingChanges(userId)).toBe(0);
    expect(syncPendingChanges).not.toHaveBeenCalled();
    expect(result.current.status).toBe('saved');
  });
});
