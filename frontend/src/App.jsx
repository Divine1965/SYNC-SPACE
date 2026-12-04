import { useEffect } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import GlobalNotice from './components/GlobalNotice.jsx';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import AppLayout from './layouts/AppLayout.jsx';
import DashboardPage from './pages/DashboardPage.jsx';
import LandingPage from './pages/LandingPage.jsx';
import LoginPage from './pages/LoginPage.jsx';
import NotFoundPage from './pages/NotFoundPage.jsx';
import RegisterPage from './pages/RegisterPage.jsx';
import WorkspaceEditorPage from './pages/WorkspaceEditorPage.jsx';
import WorkspacePage from './pages/WorkspacePage.jsx';
import useOfflineLifecycle from './hooks/useOfflineLifecycle.js';
import { getCurrentUser } from './services/authService.js';
import useAppStore from './store/useAppStore.js';

export default function App() {
  useOfflineLifecycle();
  const token = useAppStore((state) => state.token);
  const user = useAppStore((state) => state.user);
  const authStatus = useAppStore((state) => state.authStatus);
  const setAuthenticatedUser = useAppStore((state) => state.setAuthenticatedUser);
  const clearSession = useAppStore((state) => state.clearSession);
  const setAuthStatus = useAppStore((state) => state.setAuthStatus);

  useEffect(() => {
    if (!token || authStatus !== 'loading') {
      return undefined;
    }

    if (!navigator.onLine && user) {
      setAuthStatus('authenticated');
      return undefined;
    }

    let active = true;
    getCurrentUser()
      .then(({ user: currentUser }) => {
        if (active) {
          setAuthenticatedUser(currentUser);
        }
      })
      .catch((error) => {
        if (!active) {
          return;
        }
        if (error.response?.status === 401) {
          clearSession();
        } else if (user) {
          setAuthStatus('authenticated');
        } else {
          setAuthStatus('error');
        }
      });

    return () => {
      active = false;
    };
  }, [authStatus, clearSession, setAuthStatus, setAuthenticatedUser, token, user]);

  return (
    <>
      <Routes>
        <Route
          path="/"
          element={authStatus === 'authenticated' ? <Navigate to="/dashboard" replace /> : <LandingPage />}
        />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route element={<ProtectedRoute />}>
          <Route element={<AppLayout />}>
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/workspace" element={<WorkspacePage />} />
          </Route>
          <Route path="/workspace/:workspaceId" element={<WorkspaceEditorPage />} />
        </Route>
        <Route path="/home" element={<Navigate to="/" replace />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
      <GlobalNotice />
    </>
  );
}

