import { useState } from 'react';

const CONFLICT_FIELDS = [
  ['workspaceTitle', 'Workspace title'],
  ['documentContent', 'Document content'],
  ['currentSection', 'Current section'],
  ['notes', 'Notes'],
  ['tasks', 'Tasks'],
  ['scrollPosition', 'Scroll position'],
  ['selectedItem', 'Selected item'],
  ['sidebarOpen', 'Navigation panel'],
  ['openPanel', 'Details panel'],
];

function formatValue(value) {
  if (typeof value === 'string') {
    return value || 'Empty';
  }
  return JSON.stringify(value, null, 2) ?? 'Empty';
}

function getLocalFieldValue(localState, conflict, field) {
  if (localState && Object.hasOwn(localState, field)) {
    return localState[field];
  }
  if (conflict.resolutionLocalState && Object.hasOwn(conflict.resolutionLocalState, field)) {
    return conflict.resolutionLocalState[field];
  }
  return conflict.localState?.[field];
}

export default function ConflictResolutionDialog({
  conflict,
  localState,
  busy = false,
  error = '',
  onClose,
  onResolve,
}) {
  const [fieldChoices, setFieldChoices] = useState({});
  if (!conflict) {
    return error ? (
      <div className="dialog-backdrop conflict-backdrop">
        <section className="confirm-dialog conflict-dialog" role="dialog" aria-modal="true">
          <h2>Conflict details unavailable</h2>
          <p className="conflict-error" role="alert">{error}</p>
          <div className="conflict-actions">
            <button className="button button-outline" type="button" onClick={onClose}>Close</button>
          </div>
        </section>
      </div>
    ) : null;
  }

  return (
    <div className="dialog-backdrop conflict-backdrop">
      <section
        className="confirm-dialog conflict-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="conflict-dialog-title"
      >
        <h2 id="conflict-dialog-title">Resolve concurrent edits</h2>
        <p>
          Revision {conflict.baseRevision} was edited on more than one device.
          Compare the saved server version with your local version before choosing.
        </p>
        <div className="conflict-version-labels">
          <strong>Server · revision {conflict.serverRevision}</strong>
          <strong>Local · {conflict.localDeviceName || 'this device'}</strong>
        </div>
        <div className="conflict-fields">
          {CONFLICT_FIELDS.map(([field, label]) => (
            <section className="conflict-field" key={field}>
              <h3>{label}</h3>
              <div className="conflict-field-values">
                <pre>{formatValue(conflict.serverState?.[field])}</pre>
                <pre>{formatValue(getLocalFieldValue(localState, conflict, field))}</pre>
              </div>
              <label>
                Use for resolved version
                <select
                  aria-label={`${label} version`}
                  value={fieldChoices[field] ?? (conflict.serverState ? 'server' : 'local')}
                  onChange={(event) => {
                    setFieldChoices((current) => ({ ...current, [field]: event.target.value }));
                  }}
                >
                  <option value="server" disabled={!conflict.serverState}>Server version</option>
                  <option value="local">Local version</option>
                </select>
              </label>
            </section>
          ))}
        </div>
        {error && <p className="conflict-error" role="alert">{error}</p>}
        <div className="conflict-actions">
          <button className="button button-outline" type="button" disabled={busy} onClick={onClose}>
            Close
          </button>
          <button className="button button-outline" type="button" disabled={busy} onClick={() => onResolve('keep-server')}>
            Keep server
          </button>
          <button className="button button-outline" type="button" disabled={busy} onClick={() => onResolve('keep-local')}>
            Keep local
          </button>
          <button className="button button-primary" type="button" disabled={busy} onClick={() => onResolve('manual', fieldChoices)}>
            {busy ? 'Resolving…' : 'Apply field choices'}
          </button>
        </div>
      </section>
    </div>
  );
}
