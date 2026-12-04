import { Navigate, Outlet } from 'react-router-dom';
import ErrorMessage from './ErrorMessage.jsx';
import Loading from './Loading.jsx';
import useAppStore from '../store/useAppStore.js';

export default function ProtectedRoute() {
  const authStatus = useAppStore((state) => state.authStatus);
  const setAuthStatus = useAppStore((state) => state.setAuthStatus);

  if (authStatus === 'loading') {
    return <Loading label="Restoring your session…" />;
  }

  if (authStatus === 'error') {
    return (
      <main className="auth-main">
        <div className="auth-form-wrap">
          <ErrorMessage title="Could not restore your session" message="Check your connection and try again." />
          <button className="button button-primary" onClick={() => setAuthStatus('loading')} type="button">
            Retry
          </button>
        </div>
      </main>
    );
  }

  if (authStatus !== 'authenticated') {
    return <Navigate to="/login" replace />;
  }

  return <Outlet />;
}
