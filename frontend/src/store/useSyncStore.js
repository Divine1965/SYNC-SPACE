import { create } from 'zustand';

const initialOnline = typeof navigator === 'undefined' || navigator.onLine;

const useSyncStore = create((set) => ({
  isOnline: initialOnline,
  status: initialOnline ? 'online' : 'offline',
  pendingCount: 0,
  lastSyncedAt: null,
  error: '',
  hasConflict: false,
  conflictId: null,
  conflictWorkspaceId: null,
  realtimeStatus: 'disconnected',
  setOnline: (isOnline) => set((current) => ({
    isOnline,
    status: isOnline ? (current.status === 'offline' ? 'online' : current.status) : 'offline',
    error: isOnline ? current.error : '',
  })),
  setPendingCount: (pendingCount) => set({ pendingCount }),
  setLastSyncedAt: (lastSyncedAt) => set({ lastSyncedAt }),
  setSyncStatus: ({
    status,
    error = '',
    hasConflict = false,
    conflictId = null,
    conflictWorkspaceId = null,
    lastSyncedAt,
  } = {}) => set((current) => ({
    status: status ?? current.status,
    error,
    hasConflict,
    conflictId,
    conflictWorkspaceId,
    lastSyncedAt: lastSyncedAt ?? current.lastSyncedAt,
  })),
  setRealtimeStatus: (realtimeStatus) => set({ realtimeStatus }),
  resetSyncState: () => set({
    isOnline: typeof navigator === 'undefined' || navigator.onLine,
    status: typeof navigator === 'undefined' || navigator.onLine ? 'online' : 'offline',
    pendingCount: 0,
    lastSyncedAt: null,
    error: '',
    hasConflict: false,
    conflictId: null,
    conflictWorkspaceId: null,
    realtimeStatus: 'disconnected',
  }),
}));

export default useSyncStore;
