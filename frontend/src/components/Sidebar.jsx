import { LayoutDashboard, LifeBuoy, Settings2 } from 'lucide-react';
import { NavLink } from 'react-router-dom';

export default function Sidebar({ isOpen = false }) {
  return (
    <aside className={`sidebar${isOpen ? ' is-open' : ''}`} aria-label="Workspace navigation">
      <div className="sidebar-label">Workspace</div>
      <NavLink to="/dashboard" end className={({ isActive }) => `sidebar-link${isActive ? ' active' : ''}`}>
        <LayoutDashboard size={16} /> My workspaces
      </NavLink>
      <div className="sidebar-label" style={{ marginTop: 28 }}>Manage</div>
      <span className="sidebar-link" aria-disabled="true" style={{ opacity: .48, cursor: 'not-allowed' }}>
        <Settings2 size={16} /> Settings <small style={{ marginLeft: 'auto' }}>Soon</small>
      </span>
      <div className="sidebar-bottom">
        <LifeBuoy size={16} style={{ color: '#7158e8', marginBottom: 8 }} />
        <div style={{ color: '#565a6d', fontWeight: 700 }}>Your work stays in reach</div>
        Your workspace is saved on this device and syncs to your other authorized devices when online.
      </div>
    </aside>
  );
}

