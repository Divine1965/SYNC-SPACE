import { useCallback, useEffect, useRef, useState } from 'react';
import {
  countPendingChanges,
  saveLocalWorkspaceState,
} from '../offline/database.js';
import { syncPendingChanges } from '../offline/syncService.js';
import useSyncStore from '../store/useSyncStore.js';
import getApiErrorMessage from '../utils/getApiErrorMessage.js';

export default function useWorkspaceAutosave({
  userId,
  workspaceId,
  state,
  initialRevision = 0,
  enabled,
  debounceMs = 700,
}) {
  const [status, setStatus] = useState('saved');
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(initialRevision);
  const [savedAt, setSavedAt] = useState(null);
  const latestRef = useRef({ state, serialized: JSON.stringify(state) });
  const lastPersistedRef = useRef(null);
  const initializedKeyRef = useRef(null);
  const localWriteQueueRef = useRef(Promise.resolve());
  const syncTimerRef = useRef(null);
  const workspaceKey = `${userId}:${workspaceId}`;
  const serialized = JSON.stringify(state);
  latestRef.current = { state, serialized };

  const persistSnapshot = useCallback(async (snapshot, key) => {
    if (!enabled || !userId || !workspaceId) {
      return;
    }
    setStatus('saving');
    setError('');
    try {
      const saved = await saveLocalWorkspaceState(userId, workspaceId, snapshot.state);
      if (initializedKeyRef.current !== key) {
        return;
      }
      lastPersistedRef.current = snapshot.serialized;
      setRevision(saved.localRevision);
      setSavedAt(saved.updatedAt);
      setStatus('saved');
      useSyncStore.getState().setPendingCount(await countPendingChanges(userId));

      if (navigator.onLine) {
        clearTimeout(syncTimerRef.current);
        syncTimerRef.current = setTimeout(async () => {
          await localWriteQueueRef.current;
          if (initializedKeyRef.current === key) {
            await syncPendingChanges(userId);
          }
        }, debounceMs);
      }
    } catch (saveError) {
      if (initializedKeyRef.current === key) {
        setError(getApiErrorMessage(saveError, 'Your changes could not be saved to this device.'));
        setStatus('failed');
      }
    }
  }, [debounceMs, enabled, userId, workspaceId, workspaceKey]);

  useEffect(() => {
    if (!enabled || !userId || !workspaceId) {
      return undefined;
    }
    if (initializedKeyRef.current !== workspaceKey) {
      initializedKeyRef.current = workspaceKey;
      clearTimeout(syncTimerRef.current);
      lastPersistedRef.current = serialized;
      setRevision(initialRevision);
      setSavedAt(null);
      setError('');
      setStatus('saved');
      return undefined;
    }
    if (serialized === lastPersistedRef.current) {
      return undefined;
    }

    clearTimeout(syncTimerRef.current);
    setStatus('saving');
    const snapshot = { state, serialized };
    localWriteQueueRef.current = localWriteQueueRef.current
      .catch(() => undefined)
      .then(() => persistSnapshot(snapshot, workspaceKey));
    return undefined;
  }, [enabled, initialRevision, persistSnapshot, serialized, state, userId, workspaceId, workspaceKey]);

  useEffect(() => () => clearTimeout(syncTimerRef.current), []);

  const retry = useCallback(async () => {
    await persistSnapshot(latestRef.current, workspaceKey);
    if (navigator.onLine && initializedKeyRef.current === workspaceKey) {
      await syncPendingChanges(userId, { manual: true });
    }
  }, [persistSnapshot, userId, workspaceKey]);

  const acceptRemoteState = useCallback((remoteState, localRevision, updatedAt) => {
    const remoteSerialized = JSON.stringify(remoteState);
    latestRef.current = { state: remoteState, serialized: remoteSerialized };
    lastPersistedRef.current = remoteSerialized;
    setRevision(localRevision);
    setSavedAt(updatedAt);
    setError('');
    setStatus('saved');
  }, []);

  return { acceptRemoteState, error, retry, revision, savedAt, status };
}
