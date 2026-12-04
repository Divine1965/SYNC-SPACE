import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Pencil, Save } from 'lucide-react';
import { Link, Navigate, useParams } from 'react-router-dom';
import ErrorMessage from '../components/ErrorMessage.jsx';
import Loading from '../components/Loading.jsx';
import WorkspaceForm from '../components/WorkspaceForm.jsx';
import { getWorkspace, updateWorkspace } from '../services/workspaceService.js';
import useAppStore from '../store/useAppStore.js';
import getApiErrorMessage from '../utils/getApiErrorMessage.js';

export default function WorkspacePage() {
  const { workspaceId } = useParams();
  const setNotification = useAppStore((state) => state.setNotification);
  const [workspace, setWorkspace] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const loadWorkspace = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      setWorkspace(await getWorkspace(workspaceId));
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, 'Unable to load this workspace.'));
    } finally {
      setIsLoading(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    if (workspaceId) {
      loadWorkspace();
    }
  }, [loadWorkspace, workspaceId]);

  async function handleUpdate(payload) {
    setIsSaving(true);
    setError('');
    try {
      const updated = await updateWorkspace(workspaceId, payload);
      setWorkspace(updated);
      setIsEditing(false);
      setNotification({ type: 'success', message: 'Workspace updated.' });
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, 'Unable to update this workspace.'));
    } finally {
      setIsSaving(false);
    }
  }

  if (!workspaceId) {
    return <Navigate to="/dashboard" replace />;
  }
  if (isLoading) {
    return <Loading label="Loading workspace…" />;
  }
  if (error && !workspace) {
    return (
      <section className="workspace-panel">
        <ErrorMessage title="Workspace unavailable" message={error} />
        <Link className="button button-outline" to="/dashboard"><ArrowLeft size={15} /> Back to dashboard</Link>
      </section>
    );
  }

  return (
    <>
      <div className="page-heading">
        <div>
          <h1 className="font-display">{workspace.name}</h1>
          <p>{workspace.description || 'No description yet.'}</p>
        </div>
        <div className="page-heading-actions">
          <Link className="button button-outline" to="/dashboard"><ArrowLeft size={15} /> Dashboard</Link>
          {!isEditing && (
            <button className="button button-primary" type="button" onClick={() => setIsEditing(true)}>
              <Pencil size={15} /> Edit workspace
            </button>
          )}
        </div>
      </div>
      {error && <ErrorMessage title="Workspace update failed" message={error} />}
      {isEditing ? (
        <section className="workspace-panel" aria-labelledby="edit-workspace-heading">
          <h2 id="edit-workspace-heading">Edit workspace</h2>
          <WorkspaceForm
            initialWorkspace={workspace}
            onSubmit={handleUpdate}
            onCancel={() => {
              setIsEditing(false);
              setError('');
            }}
            submitLabel="Save changes"
            isSubmitting={isSaving}
          />
        </section>
      ) : (
        <section className="workspace-detail">
          <div className="empty-icon"><Save size={24} /></div>
          <h2>Workspace details</h2>
          <p>Changes to this workspace are saved to your account.</p>
          <button className="button button-outline" type="button" onClick={() => setIsEditing(true)}>
            <Pencil size={15} /> Edit details
          </button>
        </section>
      )}
    </>
  );
}
