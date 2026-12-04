import { useState } from 'react';

export default function WorkspaceForm({
  initialWorkspace,
  onSubmit,
  onCancel,
  submitLabel = 'Create workspace',
  isSubmitting = false,
}) {
  const [name, setName] = useState(initialWorkspace?.name ?? '');
  const [description, setDescription] = useState(initialWorkspace?.description ?? '');

  function handleSubmit(event) {
    event.preventDefault();
    onSubmit({ name, description });
  }

  return (
    <form className="workspace-form" onSubmit={handleSubmit}>
      <label className="form-label" htmlFor="workspace-name">Workspace name</label>
      <input
        className="form-input"
        id="workspace-name"
        name="name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        maxLength={100}
        required
      />
      <label className="form-label" htmlFor="workspace-description">Description <span>(optional)</span></label>
      <textarea
        className="form-input form-textarea"
        id="workspace-description"
        name="description"
        value={description}
        onChange={(event) => setDescription(event.target.value)}
        maxLength={500}
        rows={3}
      />
      <div className="workspace-form-actions">
        {onCancel && (
          <button className="button button-outline" type="button" onClick={onCancel} disabled={isSubmitting}>
            Cancel
          </button>
        )}
        <button className="button button-primary" type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'Saving…' : submitLabel}
        </button>
      </div>
    </form>
  );
}
