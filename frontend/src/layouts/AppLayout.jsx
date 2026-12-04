import { Outlet } from 'react-router-dom';
import Navbar from '../components/Navbar.jsx';
import OfflineStatusBar from '../components/OfflineStatusBar.jsx';
import Sidebar from '../components/Sidebar.jsx';
import useAppStore from '../store/useAppStore.js';

export default function AppLayout() {
  const sidebarOpen = useAppStore((state) => state.isSidebarOpen);
  const setSidebarOpen = useAppStore((state) => state.setSidebarOpen);

  return (
    <div className="app-shell">
      <Navbar
        isMenuOpen={sidebarOpen}
        onMenuClick={() => setSidebarOpen(!sidebarOpen)}
      />
      <OfflineStatusBar />
      <div className="workspace-layout">
        <Sidebar isOpen={sidebarOpen} />
        <main className="main-content" onClick={() => sidebarOpen && setSidebarOpen(false)}>
          <Outlet />
        </main>
      </div>
    </div>
  );
}

