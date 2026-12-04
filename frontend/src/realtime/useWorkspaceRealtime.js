import { useEffect, useRef } from 'react';
import createSocketClient from './socketClient.js';
import useSyncStore from '../store/useSyncStore.js';
import { getDeviceIdentity } from './deviceIdentity.js';

export default function useWorkspaceRealtime({
  token,
  workspaceId,
  serverRevision,
  onRemoteState,
  onConflict,
  onDevicesChanged,
}) {
  const callbacksRef = useRef({ onRemoteState, onConflict, onDevicesChanged });
  callbacksRef.current = { onRemoteState, onConflict, onDevicesChanged };
  const revisionRef = useRef(serverRevision);
  revisionRef.current = serverRevision;

  useEffect(() => {
    if (!token || !workspaceId) {
      return undefined;
    }

    const socket = createSocketClient(token);
    const { deviceId } = getDeviceIdentity();
    useSyncStore.getState().setRealtimeStatus('connecting');

    const requestSync = () => {
      socket.emit('join-workspace', { workspaceId }, (result) => {
        if (!result?.ok) {
          useSyncStore.getState().setRealtimeStatus('disconnected');
          return;
        }
        socket.emit('sync-request', {
          workspaceId,
          knownRevision: revisionRef.current,
        });
        callbacksRef.current.onDevicesChanged?.();
      });
    };
    const handleRemoteState = (payload) => {
      if (payload?.workspaceId === workspaceId && Number.isInteger(payload.revision)) {
        callbacksRef.current.onRemoteState?.(payload);
      }
    };
    const handleConflict = (payload) => {
      if (payload?.workspaceId === workspaceId && typeof payload.conflictId === 'string') {
        callbacksRef.current.onConflict?.(payload);
      }
    };

    socket.on('connect', () => {
      useSyncStore.getState().setRealtimeStatus('connected');
      requestSync();
    });
    socket.on('disconnect', () => {
      useSyncStore.getState().setRealtimeStatus('disconnected');
    });
    socket.on('connect_error', () => {
      useSyncStore.getState().setRealtimeStatus('disconnected');
    });
    socket.on('state-updated', (payload) => {
      if (payload?.deviceId !== deviceId) {
        handleRemoteState(payload);
      }
    });
    socket.on('sync-response', handleRemoteState);
    socket.on('conflict-detected', handleConflict);
    socket.on('conflict-resolved', () => {
      socket.emit('sync-request', {
        workspaceId,
        knownRevision: revisionRef.current,
      });
      callbacksRef.current.onDevicesChanged?.();
    });
    socket.on('device-connected', () => callbacksRef.current.onDevicesChanged?.());
    socket.on('device-disconnected', () => callbacksRef.current.onDevicesChanged?.());
    socket.connect();

    return () => {
      if (socket.connected) {
        socket.emit('leave-workspace', { workspaceId });
      }
      socket.disconnect();
      useSyncStore.getState().setRealtimeStatus('disconnected');
    };
  }, [token, workspaceId]);
}
