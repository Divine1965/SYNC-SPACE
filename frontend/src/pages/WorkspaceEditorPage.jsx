import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckSquare2,
  ChevronDown,
  CircleHelp,
  FileText,
  History,
  ListTodo,
  LoaderCircle,
  PanelLeft,
  PanelRight,
  Plus,
  StickyNote,
  X,
} from 'lucide-react';
import { Link, Navigate, useParams } from 'react-router-dom';
import ErrorMessage from '../components/ErrorMessage.jsx';
import ConflictResolutionDialog from '../components/ConflictResolutionDialog.jsx';
import Loading from '../components/Loading.jsx';
import OfflineStatusBar from '../components/OfflineStatusBar.jsx';
import {
  getWorkspaceConflict,
  getWorkspace,
  getWorkspaceHistory,
  getWorkspaceState,
  listDevices,
  resolveWorkspaceConflict,
} from '../services/workspaceService.js';
import useWorkspaceAutosave from '../hooks/useWorkspaceAutosave.js';
import useWorkspaceRealtime from '../realtime/useWorkspaceRealtime.js';
import {
  applyConflictResolution,
  cacheWorkspace,
  cacheWorkspaceState,
  countPendingChanges,
  countPendingWorkspaceChanges,
  getPendingChanges,
  setCurrentWorkspace,
} from '../offline/database.js';
import { syncPendingChanges } from '../offline/syncService.js';
import getApiErrorMessage from '../utils/getApiErrorMessage.js';
import useAppStore from '../store/useAppStore.js';
import useSyncStore from '../store/useSyncStore.js';

const SECTIONS = [
  { id: 'document', label: 'Document', icon: FileText },
  { id: 'notes', label: 'Notes', icon: StickyNote },
  { id: 'tasks', label: 'Tasks', icon: ListTodo },
];

function createDefaultState(workspaceId, workspaceTitle) {
  return {
    workspaceId,
    workspaceTitle,
    currentSection: 'document',
    documentContent: '',
    scrollPosition: 0,
    selectedItem: null,
    sidebarOpen: true,
    openPanel: 'details',
    notes: [],
    tasks: [],
    lastUpdatedAt: new Date().toISOString(),
  };
}

function createItemId() {
  return globalThis.crypto?.randomUUID?.()
    ?? `item-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function formatUpdatedAt(value) {
  if (!value) {
    return 'Not saved yet';
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Recently' : date.toLocaleString();
}

export default function WorkspaceEditorPage() {
  const { workspaceId } = useParams();
  const user = useAppStore((store) => store.user);
  const token = useAppStore((store) => store.token);
  const syncStatus = useSyncStore();
  const [workspace, setWorkspace] = useState(null);
  const [editorState, setEditorState] = useState(() => createDefaultState(workspaceId, ''));
  const [revision, setRevision] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [titleDraft, setTitleDraft] = useState('');
  const [history, setHistory] = useState([]);
  const [devices, setDevices] = useState([]);
  const [devicesError, setDevicesError] = useState('');
  const [serverRevision, setServerRevision] = useState(0);
  const [loadedSavedAt, setLoadedSavedAt] = useState(null);
  const [isHistoryLoading, setIsHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [historyReload, setHistoryReload] = useState(0);
  const [conflict, setConflict] = useState(null);
  const [conflictLocalState, setConflictLocalState] = useState(null);
  const [conflictError, setConflictError] = useState('');
  const [isConflictOpen, setIsConflictOpen] = useState(false);
  const [isResolvingConflict, setIsResolvingConflict] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);
  const setNotification = useAppStore((store) => store.setNotification);
  const scrollAreaRef = useRef(null);
  const scrollRestoredRef = useRef(false);
  const savedTitleRef = useRef('');
  const serverRevisionRef = useRef(0);
  const loadedWorkspaceId = workspace?.id;

  useEffect(() => {
    if (!user?.id || !workspaceId) {
      return;
    }
    void setCurrentWorkspace(user.id, workspaceId).catch((error) => {
      useAppStore.getState().setNotification({
        type: 'error',
        message: getApiErrorMessage(error, 'Could not save your recovery location on this device.'),
      });
    });
  }, [user?.id, workspaceId]);

  const autosave = useWorkspaceAutosave({
    userId: user?.id,
    workspaceId,
    state: editorState,
    initialRevision: revision,
    enabled: !isLoading && !loadError && Boolean(user?.id) && loadedWorkspaceId === workspaceId,
  });

  useEffect(() => {
    if (!workspaceId) {
      return undefined;
    }

    let active = true;
    scrollRestoredRef.current = false;
    setIsLoading(true);
    setLoadError('');
    setWorkspace(null);

    Promise.all([getWorkspace(workspaceId), getWorkspaceState(workspaceId)])
      .then(([loadedWorkspace, savedState]) => {
        if (!active) {
          return;
        }
        const state = savedState.state
          ? {
            ...createDefaultState(workspaceId, loadedWorkspace.name),
            ...savedState.state,
            workspaceId,
          }
          : createDefaultState(workspaceId, loadedWorkspace.name);
        state.lastUpdatedAt = savedState.state?.lastUpdatedAt ?? new Date().toISOString();
        setWorkspace(loadedWorkspace);
        setTitleDraft(loadedWorkspace.name);
        savedTitleRef.current = loadedWorkspace.name;
        setEditorState(state);
        setRevision(savedState.localRevision ?? savedState.revision);
        serverRevisionRef.current = savedState.revision ?? 0;
        setServerRevision(savedState.revision ?? 0);
        setLoadedSavedAt(savedState.lastLocalSavedAt ?? savedState.updatedAt ?? null);
        useSyncStore.getState().setLastSyncedAt(
          savedState.lastSyncedAt ?? savedState.updatedAt ?? null,
        );
        setIsLoading(false);
      })
      .catch((error) => {
        if (active) {
          setLoadError(getApiErrorMessage(error, 'Unable to open this workspace.'));
          setIsLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [reloadCount, workspaceId]);

  const refreshDevices = useCallback(async () => {
    if (!user?.id) {
      return;
    }
    try {
      setDevices(await listDevices());
      setDevicesError('');
    } catch (error) {
      setDevicesError(getApiErrorMessage(error, 'Device status is unavailable.'));
    }
  }, [user?.id]);

  useEffect(() => {
    void refreshDevices();
  }, [refreshDevices]);

  const handleRemoteState = useCallback(async (payload) => {
    if (
      !user?.id
      || payload.revision <= serverRevisionRef.current
    ) {
      return;
    }
    try {
      const pendingCount = await countPendingWorkspaceChanges(user.id, workspaceId);
      if (pendingCount > 0) {
        if (navigator.onLine) {
          void syncPendingChanges(user.id);
        }
        return;
      }

      const remote = await getWorkspaceState(workspaceId);
      if (remote.pendingCount > 0 || !remote.state) {
        if (navigator.onLine) {
          void syncPendingChanges(user.id);
        }
        return;
      }
      if (remote.revision <= serverRevisionRef.current) {
        return;
      }
      const remoteState = remote.state;
      const remoteWorkspace = { ...workspace, name: remoteState.workspaceTitle };
      await cacheWorkspace(user.id, remoteWorkspace);
      serverRevisionRef.current = remote.revision;
      setServerRevision(remote.revision);
      setLoadedSavedAt(remote.lastLocalSavedAt ?? remote.lastSyncedAt ?? remote.updatedAt ?? null);
      setRevision(remote.localRevision);
      setWorkspace(remoteWorkspace);
      setTitleDraft(remoteState.workspaceTitle);
      savedTitleRef.current = remoteState.workspaceTitle;
      setEditorState(remoteState);
      autosave.acceptRemoteState(
        remoteState,
        remote.localRevision,
        remote.lastSyncedAt ?? remote.updatedAt,
      );
      useSyncStore.getState().setPendingCount(await countPendingChanges(user.id));
      const currentSyncStatus = useSyncStore.getState();
      if (!currentSyncStatus.hasConflict || currentSyncStatus.conflictWorkspaceId === workspaceId) {
        useSyncStore.getState().setSyncStatus({
          status: 'synced',
          lastSyncedAt: remote.lastSyncedAt ?? remote.updatedAt,
        });
      }
      if (scrollAreaRef.current) {
        scrollAreaRef.current.scrollTop = remoteState.scrollPosition;
      }
    } catch (error) {
      useSyncStore.getState().setSyncStatus({
        status: 'failed',
        error: getApiErrorMessage(error, 'Could not apply a change from another device.'),
      });
    }
  }, [autosave.acceptRemoteState, user?.id, workspace, workspaceId]);

  const handleRemoteConflict = useCallback((payload) => {
    useSyncStore.getState().setSyncStatus({
      status: 'failed',
      error: 'Concurrent changes need your review before they can be combined.',
      hasConflict: true,
      conflictId: payload.conflictId,
      conflictWorkspaceId: payload.workspaceId,
    });
    setIsConflictOpen(true);
  }, []);

  useWorkspaceRealtime({
    token,
    workspaceId: loadedWorkspaceId === workspaceId ? workspaceId : null,
    serverRevision,
    onRemoteState: handleRemoteState,
    onConflict: handleRemoteConflict,
    onDevicesChanged: refreshDevices,
  });

  useEffect(() => {
    const conflictId = syncStatus.conflictWorkspaceId === workspaceId
      ? syncStatus.conflictId
      : null;
    if (!conflictId || !user?.id || !workspaceId) {
      setConflict(null);
      setConflictLocalState(null);
      return undefined;
    }
    let active = true;
    Promise.all([
      getWorkspaceConflict(workspaceId, conflictId),
      getPendingChanges(user.id),
    ])
      .then(([loadedConflict, pendingChanges]) => {
        if (!active) {
          return;
        }
        const latestLocalChange = pendingChanges
          .filter((change) => change.workspaceId === workspaceId)
          .at(-1);
        setConflict(loadedConflict);
        setConflictLocalState(latestLocalChange?.state ?? loadedConflict.resolutionLocalState ?? loadedConflict.localState);
        setConflictError('');
        setIsConflictOpen(true);
      })
      .catch((error) => {
        if (active) {
          setConflictError(getApiErrorMessage(error, 'Could not load both versions.'));
          setIsConflictOpen(true);
        }
      });
    return () => {
      active = false;
    };
  }, [syncStatus.conflictId, syncStatus.conflictWorkspaceId, user?.id, workspaceId]);

  async function resolveConflict(strategy, fieldChoices) {
    if (!conflict || !user?.id) {
      return;
    }
    setIsResolvingConflict(true);
    setConflictError('');
    try {
      const payload = { strategy };
      if (strategy !== 'keep-server') {
        payload.localState = conflictLocalState ?? conflict.localState;
      }
      if (strategy === 'manual') {
        payload.fieldChoices = fieldChoices;
      }
      const saved = await resolveWorkspaceConflict(workspaceId, conflict.id, payload);
      await applyConflictResolution(user.id, workspaceId, saved);
      const resolvedState = saved.state ?? createDefaultState(workspaceId, workspace.name);
      setEditorState(resolvedState);
      setTitleDraft(resolvedState.workspaceTitle);
      savedTitleRef.current = resolvedState.workspaceTitle;
      setWorkspace((current) => ({ ...current, name: resolvedState.workspaceTitle }));
      serverRevisionRef.current = saved.revision;
      setServerRevision(saved.revision);
      setLoadedSavedAt(saved.updatedAt ?? null);
      const localRecord = await cacheWorkspaceState(user.id, workspaceId, saved);
      autosave.acceptRemoteState(
        resolvedState,
        localRecord.localRevision,
        saved.updatedAt,
      );
      const remainingChanges = await countPendingChanges(user.id);
      useSyncStore.getState().setPendingCount(remainingChanges);
      useSyncStore.getState().setSyncStatus({
        status: remainingChanges ? 'syncing' : 'synced',
        error: '',
        hasConflict: false,
        conflictId: null,
        lastSyncedAt: saved.updatedAt,
      });
      setConflict(null);
      setConflictLocalState(null);
      setIsConflictOpen(false);
      await refreshDevices();
      if (remainingChanges && navigator.onLine) {
        void syncPendingChanges(user.id);
      }
    } catch (error) {
      setConflictError(getApiErrorMessage(error, 'The conflict could not be resolved. Review the latest versions and try again.'));
      if (error.response?.status === 409) {
        try {
          setConflict(await getWorkspaceConflict(workspaceId, conflict.id));
        } catch (reloadError) {
          setConflictError(getApiErrorMessage(reloadError, 'The server version changed and could not be refreshed.'));
        }
      }
    } finally {
      setIsResolvingConflict(false);
    }
  }

  useEffect(() => {
    if (isLoading || scrollRestoredRef.current || !scrollAreaRef.current) {
      return;
    }
    scrollAreaRef.current.scrollTop = editorState.scrollPosition;
    scrollRestoredRef.current = true;
  }, [editorState.scrollPosition, isLoading]);

  useEffect(() => {
    if (editorState.openPanel !== 'history' || loadedWorkspaceId !== workspaceId) {
      return undefined;
    }
    let active = true;
    setIsHistoryLoading(true);
    setHistoryError('');
    getWorkspaceHistory(workspaceId)
      .then((snapshots) => {
        if (active) {
          setHistory(snapshots);
        }
      })
      .catch((error) => {
        if (active) {
          setHistoryError(getApiErrorMessage(error, 'Unable to load version history.'));
        }
      })
      .finally(() => {
        if (active) {
          setIsHistoryLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [editorState.openPanel, historyReload, loadedWorkspaceId, workspaceId]);

  const updateEditorState = useCallback((update) => {
    setEditorState((current) => {
      const nextState = typeof update === 'function' ? update(current) : { ...current, ...update };
      if (Object.keys(nextState).every((key) => Object.is(nextState[key], current[key]))) {
        return current;
      }
      return {
        ...nextState,
        workspaceId,
        lastUpdatedAt: new Date().toISOString(),
      };
    });
  }, [workspaceId]);

  function changeTitle(value) {
    setTitleDraft(value);
    if (value.trim()) {
      savedTitleRef.current = value.trim();
      setWorkspace((current) => ({ ...current, name: value.trim() }));
    }
    updateEditorState({ workspaceTitle: value.trim() ? value : savedTitleRef.current });
  }

  function handleTitleBlur() {
    if (!titleDraft.trim()) {
      changeTitle(savedTitleRef.current);
    } else if (titleDraft !== titleDraft.trim()) {
      changeTitle(titleDraft.trim());
    }
  }

  function selectSection(section) {
    updateEditorState({ currentSection: section, selectedItem: null });
  }

  function addNote() {
    const note = { id: createItemId(), content: '' };
    updateEditorState((current) => ({
      ...current,
      currentSection: 'notes',
      selectedItem: note.id,
      notes: [...current.notes, note],
    }));
  }

  function updateNote(noteId, content) {
    updateEditorState((current) => ({
      ...current,
      selectedItem: noteId,
      notes: current.notes.map((note) => (note.id === noteId ? { ...note, content } : note)),
    }));
  }

  function removeNote(noteId) {
    updateEditorState((current) => ({
      ...current,
      selectedItem: current.selectedItem === noteId ? null : current.selectedItem,
      notes: current.notes.filter((note) => note.id !== noteId),
    }));
  }

  function addTask(event) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const text = String(formData.get('task') ?? '').trim();
    if (!text) {
      return;
    }
    const task = { id: createItemId(), text, completed: false };
    updateEditorState((current) => ({
      ...current,
      currentSection: 'tasks',
      selectedItem: task.id,
      tasks: [...current.tasks, task],
    }));
    event.currentTarget.reset();
  }

  function updateTask(taskId, update) {
    updateEditorState((current) => ({
      ...current,
      selectedItem: taskId,
      tasks: current.tasks.map((task) => (task.id === taskId ? { ...task, ...update } : task)),
    }));
  }

  function removeTask(taskId) {
    updateEditorState((current) => ({
      ...current,
      selectedItem: current.selectedItem === taskId ? null : current.selectedItem,
      tasks: current.tasks.filter((task) => task.id !== taskId),
    }));
  }

  function restoreSnapshot(snapshot) {
    const nextState = {
      ...createDefaultState(workspaceId, savedTitleRef.current),
      ...snapshot.state,
      workspaceId,
      lastUpdatedAt: new Date().toISOString(),
    };
    setTitleDraft(nextState.workspaceTitle);
    setEditorState(nextState);
    setEditorState((current) => ({ ...current, openPanel: 'details' }));
    setHistoryError('');
    setNotification({
      type: 'success',
      message: `Revision ${snapshot.revision} restored locally. The selected version will sync automatically.`,
    });
  }

  if (!workspaceId) {
    return <Navigate to="/dashboard" replace />;
  }
  if (isLoading) {
    return <main className="editor-loading"><Loading label="Opening workspace…" /></main>;
  }
  if (loadError || !workspace) {
    return (
      <main className="editor-loading">
        <section className="workspace-panel">
          <ErrorMessage title="Workspace unavailable" message={loadError || 'Workspace not found.'} />
          <Link className="button button-outline" to="/dashboard"><ArrowLeft size={15} /> Back to workspaces</Link>
        </section>
      </main>
    );
  }

  const saveStatus = autosave.status === 'failed' || syncStatus.status === 'failed'
    ? 'failed'
    : autosave.status === 'saving' || syncStatus.status === 'syncing'
      ? 'saving'
      : syncStatus.pendingCount > 0
        ? 'pending'
        : 'saved';
  const saveLabel = {
    failed: syncStatus.status === 'failed' ? 'Sync Failed' : 'Save Failed',
    pending: 'Saved on device',
    saving: syncStatus.status === 'syncing' ? 'Syncing…' : 'Saving locally…',
    saved: syncStatus.status === 'synced' ? 'Synced' : 'Saved on device',
  }[saveStatus];
  const saveError = autosave.error;
  const activeSection = SECTIONS.find((section) => section.id === editorState.currentSection);
  const unfinishedTasks = editorState.tasks.filter((task) => !task.completed).length;

  return (
    <main className={`editor-shell${editorState.sidebarOpen ? '' : ' editor-shell-sidebar-closed'}${editorState.openPanel ? '' : ' editor-shell-panel-closed'}`}>
      <header className="editor-topbar">
        <Link className="editor-back" to="/dashboard" aria-label="Back to workspaces">
          <ArrowLeft size={17} />
        </Link>
        <button
          className="editor-icon-button"
          type="button"
          aria-label={editorState.sidebarOpen ? 'Close workspace navigation' : 'Open workspace navigation'}
          onClick={() => updateEditorState({ sidebarOpen: !editorState.sidebarOpen })}
        >
          <PanelLeft size={17} />
        </button>
        <div className="editor-title-wrap">
          <input
            className="editor-title-input"
            aria-label="Workspace title"
            value={titleDraft}
            onChange={(event) => changeTitle(event.target.value)}
            onBlur={handleTitleBlur}
            maxLength={100}
          />
          <span className="editor-subtitle">Workspace editor</span>
        </div>
        <div className={`editor-save-status editor-save-${saveStatus}`} role="status" aria-live="polite">
            {saveStatus === 'saving'
              ? <LoaderCircle size={15} className="editor-spin" />
              : saveStatus === 'failed'
                ? <AlertCircle size={15} />
                : <Check size={15} />}
          <span>{saveLabel}</span>
          <span className="editor-revision">local r{autosave.revision}</span>
        </div>
        <button
          className={`editor-icon-button${editorState.openPanel === 'history' ? ' active' : ''}`}
          type="button"
          aria-label="Version history"
          onClick={() => updateEditorState({ openPanel: editorState.openPanel === 'history' ? null : 'history' })}
        >
          <History size={17} />
          <span className="editor-topbar-label">History</span>
        </button>
        <button
          className={`editor-icon-button${editorState.openPanel === 'details' ? ' active' : ''}`}
          type="button"
          aria-label={editorState.openPanel === 'details' ? 'Close details panel' : 'Open details panel'}
          onClick={() => updateEditorState({ openPanel: editorState.openPanel === 'details' ? null : 'details' })}
        >
          <PanelRight size={17} />
        </button>
      </header>
      <OfflineStatusBar
        compact
        workspaceId={workspaceId}
        onResolveConflict={() => setIsConflictOpen(true)}
      />
      {saveError && (
        <div className="editor-save-error">
          <ErrorMessage title="Local save failed" message={saveError} />
          <button className="button button-outline" type="button" onClick={autosave.retry}>Retry local save</button>
        </div>
      )}
      <div className="editor-workspace">
        <aside className="editor-sidebar" aria-label="Editor sections">
          <div className="editor-sidebar-heading">
            <span className="editor-sidebar-kicker">Workspace</span>
            <span className="editor-sidebar-name">{workspace.name}</span>
          </div>
          <div className="editor-sidebar-label">Sections</div>
          <nav className="editor-section-nav" aria-label="Workspace sections">
            {SECTIONS.map(({ id, label, icon: Icon }) => (
              <button
                className={`editor-section-link${editorState.currentSection === id ? ' active' : ''}`}
                key={id}
                type="button"
                aria-label={label}
                aria-current={editorState.currentSection === id ? 'page' : undefined}
                onClick={() => selectSection(id)}
              >
                <Icon size={16} />
                <span>{label}</span>
                {id === 'tasks' && <small>{unfinishedTasks}</small>}
              </button>
            ))}
          </nav>
          <div className="editor-sidebar-bottom">
            <CircleHelp size={15} />
            <span>Changes save automatically.</span>
          </div>
        </aside>

        <section
          className="editor-content"
          ref={scrollAreaRef}
          onScroll={(event) => {
            const scrollPosition = Math.round(event.currentTarget.scrollTop);
            setEditorState((current) => {
              if (current.scrollPosition === scrollPosition) {
                return current;
              }
              return { ...current, scrollPosition, lastUpdatedAt: new Date().toISOString() };
            });
          }}
        >
          <div className="editor-content-inner">
            <div className="editor-breadcrumb">
              <span>{workspace.name}</span><ChevronDown size={13} /><span>{activeSection?.label}</span>
            </div>
            {editorState.currentSection === 'document' && (
              <section className="editor-section" aria-labelledby="document-section-title">
                <div className="editor-section-heading">
                  <div>
                    <span className="editor-eyebrow">YOUR DOCUMENT</span>
                    <h1 id="document-section-title">Working document</h1>
                    <p>Write freely. Your changes are saved as you work.</p>
                  </div>
                  <span className="editor-word-count">
                    {editorState.documentContent.trim() ? editorState.documentContent.trim().split(/\s+/).length : 0} words
                  </span>
                </div>
                <textarea
                  className="document-editor"
                  aria-label="Document content"
                  placeholder="Start writing your thoughts, plans, or working notes…"
                  value={editorState.documentContent}
                  onChange={(event) => updateEditorState({ documentContent: event.target.value })}
                  onFocus={() => updateEditorState({ selectedItem: 'document' })}
                />
              </section>
            )}
            {editorState.currentSection === 'notes' && (
              <section className="editor-section" aria-labelledby="notes-section-title">
                <div className="editor-section-heading">
                  <div>
                    <span className="editor-eyebrow">QUICK CAPTURE</span>
                    <h1 id="notes-section-title">Notes</h1>
                    <p>Keep useful details close to this workspace.</p>
                  </div>
                  <button className="button button-primary" type="button" onClick={addNote}><Plus size={15} /> Add note</button>
                </div>
                {editorState.notes.length ? (
                  <div className="editor-note-list">
                    {editorState.notes.map((note, index) => (
                      <article className={`editor-note${editorState.selectedItem === note.id ? ' selected' : ''}`} key={note.id}>
                        <button className="editor-note-select" type="button" onClick={() => updateEditorState({ selectedItem: note.id })}>
                          <StickyNote size={15} /> Note {index + 1}
                        </button>
                        <button className="editor-remove-button" type="button" aria-label={`Remove note ${index + 1}`} onClick={() => removeNote(note.id)}>
                          <X size={15} />
                        </button>
                        <textarea
                          aria-label={`Note ${index + 1} content`}
                          value={note.content}
                          placeholder="Write a note…"
                          onChange={(event) => updateNote(note.id, event.target.value)}
                        />
                      </article>
                    ))}
                  </div>
                ) : (
                  <div className="editor-section-empty">
                    <StickyNote size={23} />
                    <p>No notes yet. Add one to capture a useful detail.</p>
                    <button className="button button-outline" type="button" onClick={addNote}><Plus size={15} /> Add your first note</button>
                  </div>
                )}
              </section>
            )}
            {editorState.currentSection === 'tasks' && (
              <section className="editor-section" aria-labelledby="tasks-section-title">
                <div className="editor-section-heading">
                  <div>
                    <span className="editor-eyebrow">NEXT ACTIONS</span>
                    <h1 id="tasks-section-title">Tasks</h1>
                    <p>{unfinishedTasks} unfinished {unfinishedTasks === 1 ? 'task' : 'tasks'} in this workspace.</p>
                  </div>
                </div>
                <form className="editor-task-form" onSubmit={addTask}>
                  <input className="form-input" name="task" aria-label="New task" placeholder="Add a task…" maxLength={2000} />
                  <button className="button button-primary" type="submit"><Plus size={15} /> Add task</button>
                </form>
                {editorState.tasks.length ? (
                  <ul className="editor-task-list">
                    {editorState.tasks.map((task) => (
                      <li className={`editor-task${task.completed ? ' completed' : ''}${editorState.selectedItem === task.id ? ' selected' : ''}`} key={task.id}>
                        <input
                          type="checkbox"
                          aria-label={`Mark ${task.text} complete`}
                          checked={task.completed}
                          onChange={(event) => updateTask(task.id, { completed: event.target.checked })}
                        />
                        <button className="editor-task-text" type="button" onClick={() => updateEditorState({ selectedItem: task.id })}>
                          {task.text}
                        </button>
                        <button className="editor-remove-button" type="button" aria-label={`Remove ${task.text}`} onClick={() => removeTask(task.id)}>
                          <X size={15} />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="editor-section-empty">
                    <CheckSquare2 size={23} />
                    <p>No tasks yet. Add one when you know what comes next.</p>
                  </div>
                )}
              </section>
            )}
            <div className="editor-last-updated">Working context updated {formatUpdatedAt(editorState.lastUpdatedAt)}</div>
          </div>
        </section>

        {editorState.openPanel && (
          <aside className="editor-inspector" aria-label={editorState.openPanel === 'history' ? 'Version history' : 'Workspace details'}>
            <div className="editor-inspector-header">
              <div>
                <span className="editor-sidebar-label">{editorState.openPanel === 'history' ? 'VERSIONS' : 'WORKSPACE'}</span>
                <h2>{editorState.openPanel === 'history' ? 'Version history' : 'Details'}</h2>
              </div>
              <button className="editor-icon-button" type="button" aria-label="Close side panel" onClick={() => updateEditorState({ openPanel: null })}>
                <X size={16} />
              </button>
            </div>
            {editorState.openPanel === 'details' ? (
              <div className="editor-details">
                <div className="editor-detail-card">
                  <span>Current section</span>
                  <strong>{activeSection?.label}</strong>
                </div>
                <div className="editor-detail-card">
                  <span>Unfinished tasks</span>
                  <strong>{unfinishedTasks}</strong>
                </div>
                <div className="editor-detail-card">
                  <span>Notes</span>
                  <strong>{editorState.notes.length}</strong>
                </div>
                <div className="editor-detail-card">
                  <span>Selected item</span>
                  <strong>{editorState.selectedItem ?? 'Nothing selected'}</strong>
                </div>
                <div className="editor-detail-card">
                  <span>Local revision</span>
                  <strong>{autosave.revision}</strong>
                </div>
                <div className="editor-detail-card">
                  <span>Last saved on this device</span>
                  <strong>{formatUpdatedAt(autosave.savedAt ?? loadedSavedAt ?? workspace.updatedAt)}</strong>
                </div>
                <div className="editor-detail-card">
                  <span>Last synchronized</span>
                  <strong>{formatUpdatedAt(syncStatus.lastSyncedAt)}</strong>
                </div>
                <div className="editor-detail-card">
                  <span>Live updates</span>
                  <strong>{syncStatus.realtimeStatus === 'connected' ? 'Connected' : 'Reconnecting'}</strong>
                </div>
                <section className="editor-device-list" aria-label="Registered devices">
                  <h3>Devices</h3>
                  {devicesError ? (
                    <>
                      <p role="status">{devicesError}</p>
                      <button className="button button-outline" type="button" onClick={refreshDevices}>Retry device status</button>
                    </>
                  ) : devices.length ? (
                    devices.map((device) => (
                      <div className="editor-device-item" key={device.deviceId}>
                        <span className={`editor-device-indicator editor-device-${device.connectionStatus}`} />
                        <span>{device.deviceName}</span>
                        <small>{device.connectionStatus}</small>
                      </div>
                    ))
                  ) : (
                    <p>Devices appear here when they connect.</p>
                  )}
                </section>
              </div>
            ) : (
              <div className="editor-history">
                {isHistoryLoading ? (
                  <Loading label="Loading versions…" />
                ) : historyError ? (
                  <>
                    <ErrorMessage title="History unavailable" message={historyError} />
                    <button className="button button-outline" type="button" onClick={() => setHistoryReload((count) => count + 1)}>
                      Retry history
                    </button>
                  </>
                ) : history.length ? (
                  history.map((snapshot) => (
                    <article className="editor-history-item" key={snapshot.id}>
                      <div>
                        <strong>Revision {snapshot.revision}</strong>
                        <span>{formatUpdatedAt(snapshot.updatedAt)}</span>
                      </div>
                      <p>
                        {snapshot.state?.workspaceTitle || 'Workspace'} · {snapshot.state?.currentSection || 'No saved state'}
                        {snapshot.deviceName ? ` · ${snapshot.deviceName}` : ''}
                      </p>
                      {!snapshot.current && snapshot.state && (
                        <button className="button button-outline" type="button" onClick={() => restoreSnapshot(snapshot)}>
                          Restore this version
                        </button>
                      )}
                    </article>
                  ))
                ) : (
                  <div className="editor-history-empty">
                    <History size={21} />
                    <p>Earlier saved versions will appear here after your next change.</p>
                  </div>
                )}
              </div>
            )}
          </aside>
        )}
      </div>
      {isConflictOpen && (
        <ConflictResolutionDialog
          key={conflict?.id ?? 'conflict-loading'}
          conflict={conflict}
          localState={conflictLocalState}
          busy={isResolvingConflict}
          error={conflictError}
          onClose={() => setIsConflictOpen(false)}
          onResolve={resolveConflict}
        />
      )}
    </main>
  );
}
