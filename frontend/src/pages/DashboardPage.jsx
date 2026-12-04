import { useCallback, useEffect, useState } from 'react';
import { ArrowUpRight, Clock3, Cloud, FileClock, History, Plus, RefreshCw, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import ErrorMessage from '../components/ErrorMessage.jsx';
import Loading from '../components/Loading.jsx';
import WorkspaceCard from '../components/WorkspaceCard.jsx';
import WorkspaceForm from '../components/WorkspaceForm.jsx';
import {
  createWorkspace,
  deleteWorkspace,
  getWorkspaceHistory,
  getWorkspaceState,
  listWorkspaces,
} from '../services/workspaceService.js';
import {
  getCurrentWorkspaceId,
  listLocalRecoveryItems,
} from '../offline/database.js';
import useAppStore from '../store/useAppStore.js';
import getApiErrorMessage from '../utils/getApiErrorMessage.js';

function formatTime(value) {
  if (!value) {
    return 'Not available';
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Not available' : date.toLocaleString();
}

function RecoverySkeleton() {
  return (
    <div className="recovery-skeleton-list" aria-hidden="true">
      {[0, 1, 2].map((item) => (
        <div className="recovery-skeleton" key={item}>
          <span />
          <div><i /><i /><i /></div>
          <b />
        </div>
      ))}
    </div>
  );
}

export default function DashboardPage() {
  const setNotification = useAppStore((state) => state.setNotification);
  const user = useAppStore((state) => state.user);
  const [workspaces, setWorkspaces] = useState([]);
  const [recoveryItems, setRecoveryItems] = useState([]);
  const [lastWorkspaceId, setLastWorkspaceId] = useState(null);
  const [isRecoveryLoading, setIsRecoveryLoading] = useState(true);
  const [recoveryError, setRecoveryError] = useState('');
  const [recoveryReload, setRecoveryReload] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [workspaceToDelete, setWorkspaceToDelete] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const loadWorkspaces = useCallback(async () => {
    setIsLoading(true);
    setLoadError('');
    try {
      setWorkspaces(await listWorkspaces());
    } catch (error) {
      setLoadError(getApiErrorMessage(error, 'Unable to load your workspaces.'));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadWorkspaces();
  }, [loadWorkspaces]);

  useEffect(() => {
    if (!user?.id) {
      setRecoveryItems([]);
      setLastWorkspaceId(null);
      setIsRecoveryLoading(false);
      return undefined;
    }

    let active = true;
    async function loadRecoveryItems() {
      setIsRecoveryLoading(true);
      setRecoveryError('');
      try {
        const [currentWorkspaceId, cachedItems] = await Promise.all([
          getCurrentWorkspaceId(user.id),
          listLocalRecoveryItems(user.id),
        ]);
        if (active) {
          setLastWorkspaceId(currentWorkspaceId);
          setRecoveryItems(cachedItems);
        }

        if (navigator.onLine && workspaces.length) {
          await Promise.allSettled(workspaces.slice(0, 8).map(async (workspace) => {
            await getWorkspaceState(workspace.id);
            await getWorkspaceHistory(workspace.id);
          }));
          const refreshedItems = await listLocalRecoveryItems(user.id);
          if (active) {
            setRecoveryItems(refreshedItems);
          }
        }
      } catch (error) {
        if (active) {
          setRecoveryError(getApiErrorMessage(error, 'Recovery information is unavailable.'));
        }
      } finally {
        if (active) {
          setIsRecoveryLoading(false);
        }
      }
    }

    void loadRecoveryItems();
    return () => {
      active = false;
    };
  }, [recoveryReload, user?.id, workspaces]);

  async function handleCreate(payload) {
    setIsSubmitting(true);
    setActionError('');
    try {
      const workspace = await createWorkspace(payload);
      setWorkspaces((current) => [workspace, ...current]);
      setIsCreating(false);
      setNotification({ type: 'success', message: `${workspace.name} was created.` });
    } catch (error) {
      setActionError(getApiErrorMessage(error, 'Unable to create the workspace.'));
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleDelete() {
    if (!workspaceToDelete) {
      return;
    }
    setIsDeleting(true);
    setActionError('');
    try {
      await deleteWorkspace(workspaceToDelete.id);
      setWorkspaces((current) => current.filter((workspace) => workspace.id !== workspaceToDelete.id));
      setNotification({ type: 'success', message: `${workspaceToDelete.name} was deleted.` });
      setWorkspaceToDelete(null);
    } catch (error) {
      setActionError(getApiErrorMessage(error, 'Unable to delete the workspace.'));
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <>
      <div className="page-heading">
        <div>
          <h1 className="font-display">Your workspace</h1>
          <p>A home base for the work you want to pick up again.</p>
        </div>
        <button className="button button-primary" onClick={() => setIsCreating((current) => !current)} type="button">
          <Plus size={16} /> {isCreating ? 'Close form' : 'New workspace'}
        </button>
      </div>
      <div className="notice" style={{ marginBottom: 20 }}>
        <Sparkles size={16} style={{ flex: '0 0 auto', marginTop: 1 }} />
        <span>Your workspaces are private to your account. Local recovery copies stay on this device until they sync.</span>
      </div>
      {actionError && <ErrorMessage title="Workspace action failed" message={actionError} />}
      <section className="recovery-section" aria-labelledby="recovery-heading">
        <div className="recovery-heading">
          <div>
            <span className="recovery-kicker"><RefreshCw size={13} /> WORKSPACE RECOVERY</span>
            <h2 id="recovery-heading">Pick up where you left off</h2>
            <p>Locally saved context and pending work are kept available after a refresh or interruption.</p>
          </div>
          {lastWorkspaceId && recoveryItems.some((item) => item.id === lastWorkspaceId) && (
            <Link className="button button-outline" to={`/workspace/${lastWorkspaceId}`}>
              Resume last workspace <ArrowUpRight size={15} />
            </Link>
          )}
        </div>
        {recoveryError && (
          <>
            <ErrorMessage title="Recovery status unavailable" message={recoveryError} />
            <button
              className="button button-outline"
              type="button"
              onClick={() => setRecoveryReload((count) => count + 1)}
            >
              Retry recovery status
            </button>
          </>
        )}
        {isRecoveryLoading ? (
          <RecoverySkeleton />
        ) : recoveryItems.length ? (
          <div className="recovery-list">
            {recoveryItems.map((item) => (
              <article className="recovery-card" key={item.id}>
                <div className="recovery-card-main">
                  <div className="recovery-icon"><FileClock size={17} /></div>
                  <div className="recovery-card-title">
                    <h3>{item.name}</h3>
                    <p>
                      {item.state?.currentSection
                        ? `Last section: ${item.state.currentSection}`
                        : item.hasLocalState ? 'Saved workspace context' : 'Workspace cached for recovery'}
                    </p>
                  </div>
                </div>
                <div className="recovery-card-meta">
                  <span><Clock3 size={13} /> Last saved <strong>{formatTime(item.lastSavedAt)}</strong></span>
                  <span><Cloud size={13} /> Last synced <strong>{formatTime(item.lastSyncedAt)}</strong></span>
                  <span><RefreshCw size={13} /> Pending <strong>{item.pendingCount}</strong></span>
                  <span><History size={13} /> Available versions <strong>{item.availableVersionCount}</strong></span>
                </div>
                <div className="recovery-card-actions">
                  <Link className="button button-primary" to={`/workspace/${item.id}`}>
                    {item.hasLocalState ? 'Restore workspace' : 'Open workspace'} <ArrowUpRight size={15} />
                  </Link>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="recovery-empty">
            <FileClock size={18} />
            <span>Workspace recovery appears here after you open and save a workspace on this device.</span>
          </div>
        )}
      </section>
      {isCreating && (
        <section className="workspace-panel" aria-labelledby="create-workspace-heading">
          <h2 id="create-workspace-heading">Create a workspace</h2>
          <WorkspaceForm
            onSubmit={handleCreate}
            onCancel={() => {
              setIsCreating(false);
              setActionError('');
            }}
            isSubmitting={isSubmitting}
          />
        </section>
      )}
      {isLoading ? (
        <>
          <Loading label="Loading your workspaces…" />
          <div className="workspace-grid workspace-skeleton-grid" aria-hidden="true">
            {[0, 1, 2].map((item) => <div className="workspace-skeleton" key={item} />)}
          </div>
        </>
      ) : loadError ? (
        <section className="workspace-panel">
          <ErrorMessage title="Couldn't load workspaces" message={loadError} />
          <button className="button button-outline" type="button" onClick={loadWorkspaces}>Try again</button>
        </section>
      ) : workspaces.length ? (
        <section className="workspace-grid" aria-label="Your workspaces">
          {workspaces.map((workspace) => (
            <WorkspaceCard key={workspace.id} workspace={workspace} onDelete={setWorkspaceToDelete} />
          ))}
        </section>
      ) : !isCreating ? (
        <section className="empty-card">
          <div>
            <div className="empty-icon"><Plus size={25} /></div>
            <h2>No workspaces to show</h2>
            <p>Create a workspace to keep related context and work together.</p>
            <button className="button button-primary" onClick={() => setIsCreating(true)} type="button">
              <Plus size={15} /> Create workspace
            </button>
          </div>
        </section>
      ) : null}
      {workspaceToDelete && (
        <div className="dialog-backdrop">
          <section className="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="delete-workspace-heading">
            <h2 id="delete-workspace-heading">Delete workspace?</h2>
            <p><strong>{workspaceToDelete.name}</strong> and its saved workspace data will be permanently deleted.</p>
            <div className="workspace-form-actions">
              <button className="button button-outline" type="button" onClick={() => setWorkspaceToDelete(null)} disabled={isDeleting}>
                Cancel
              </button>
              <button className="button button-danger" type="button" onClick={handleDelete} disabled={isDeleting}>
                {isDeleting ? 'Deleting…' : 'Delete workspace'}
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
