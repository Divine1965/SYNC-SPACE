import { ArrowUpRight, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';

export default function WorkspaceCard({ workspace, onDelete }) {
  return (
    <article className="workspace-item">
      <Link className="workspace-item-link" to={`/workspace/${workspace.id}`}>
        <div className="workspace-item-top">
          <span className="workspace-item-icon">W</span>
          <ArrowUpRight size={16} aria-hidden="true" />
        </div>
        <h2>{workspace.name}</h2>
        <p>{workspace.description || 'No description yet.'}</p>
        <small>Updated {new Date(workspace.updatedAt).toLocaleDateString()}</small>
      </Link>
      <button
        className="workspace-delete-button"
        type="button"
        aria-label={`Delete ${workspace.name}`}
        onClick={() => onDelete(workspace)}
      >
        <Trash2 size={15} /> Delete
      </button>
    </article>
  );
}
