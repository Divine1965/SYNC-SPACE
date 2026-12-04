import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import createSocketClient from './socketClient.js';
import useWorkspaceRealtime from './useWorkspaceRealtime.js';
import useSyncStore from '../store/useSyncStore.js';

vi.mock('./socketClient.js', () => ({
  default: vi.fn(),
}));

function createMockSocket() {
  const handlers = new Map();
  const socket = {
    connected: false,
    emit: vi.fn((event, payload, callback) => {
      if (event === 'join-workspace') {
        callback?.({ ok: true, workspaceId: payload.workspaceId });
      }
      return socket;
    }),
    on: vi.fn((event, callback) => {
      handlers.set(event, callback);
      return socket;
    }),
    connect: vi.fn(() => {
      socket.connected = true;
      handlers.get('connect')?.();
    }),
    disconnect: vi.fn(() => {
      socket.connected = false;
    }),
    handlers,
  };
  return socket;
}

describe('workspace real-time connection', () => {
  let socket;

  beforeEach(() => {
    socket = createMockSocket();
    createSocketClient.mockReturnValue(socket);
    useSyncStore.getState().resetSyncState();
    window.localStorage.clear();
    vi.clearAllMocks();
  });

  it('joins the authorized workspace, requests missed revisions, and handles live events', () => {
    const onRemoteState = vi.fn();
    const onConflict = vi.fn();
    const onDevicesChanged = vi.fn();
    const { rerender, unmount } = renderHook(
      ({ revision }) => useWorkspaceRealtime({
        token: 'valid-session-token',
        workspaceId: '0123456789abcdef01234567',
        serverRevision: revision,
        onRemoteState,
        onConflict,
        onDevicesChanged,
      }),
      { initialProps: { revision: 4 } },
    );

    expect(createSocketClient).toHaveBeenCalledWith('valid-session-token');
    expect(socket.emit).toHaveBeenCalledWith(
      'join-workspace',
      { workspaceId: '0123456789abcdef01234567' },
      expect.any(Function),
    );
    expect(socket.emit).toHaveBeenCalledWith('sync-request', {
      workspaceId: '0123456789abcdef01234567',
      knownRevision: 4,
    });
    expect(onDevicesChanged).toHaveBeenCalledOnce();
    expect(useSyncStore.getState().realtimeStatus).toBe('connected');

    act(() => {
      socket.handlers.get('state-updated')({
        workspaceId: '0123456789abcdef01234567',
        revision: 5,
      });
      socket.handlers.get('conflict-detected')({
        workspaceId: '0123456789abcdef01234567',
        conflictId: 'conflict-123',
      });
    });
    expect(onRemoteState).toHaveBeenCalledWith(expect.objectContaining({ revision: 5 }));
    expect(onConflict).toHaveBeenCalledWith(expect.objectContaining({ conflictId: 'conflict-123' }));

    rerender({ revision: 6 });
    act(() => socket.handlers.get('connect')());
    expect(socket.emit).toHaveBeenLastCalledWith('sync-request', {
      workspaceId: '0123456789abcdef01234567',
      knownRevision: 6,
    });

    unmount();
    expect(socket.emit).toHaveBeenCalledWith(
      'leave-workspace',
      { workspaceId: '0123456789abcdef01234567' },
    );
    expect(socket.disconnect).toHaveBeenCalledOnce();
    expect(useSyncStore.getState().realtimeStatus).toBe('disconnected');
  });
});
