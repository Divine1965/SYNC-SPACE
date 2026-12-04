import { useState } from 'react';
import { ArrowUpRight, Menu, X } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import Brand from './Brand.jsx';
import { logout } from '../services/authService.js';
import {
  clearLocalAccountData,
  countPendingChanges,
} from '../offline/database.js';
import { syncPendingChanges } from '../offline/syncService.js';
import getApiErrorMessage from '../utils/getApiErrorMessage.js';
import useAppStore from '../store/useAppStore.js';
import useSyncStore from '../store/useSyncStore.js';

export default function Navbar({ onMenuClick, isMenuOpen = false }) {
  const navigate = useNavigate();
  const user = useAppStore((state) => state.user);
  const token = useAppStore((state) => state.token);
  const clearSession = useAppStore((state) => state.clearSession);
  const setNotification = useAppStore((state) => state.setNotification);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [logoutDialogPendingCount, setLogoutDialogPendingCount] = useState(0);

  async function handleLogout() {
    setIsLoggingOut(true);
    try {
      if (user?.id && navigator.onLine) {
        await syncPendingChanges(user.id);
      }
      const pendingCount = user?.id ? await countPendingChanges(user.id) : 0;
      if (pendingCount) {
        setLogoutDialogPendingCount(pendingCount);
        return;
      }
      await finishLogout(false);
    } catch (error) {
      setNotification({
        type: 'error',
        message: getApiErrorMessage(error, 'Could not safely clear local workspace data. Please try again.'),
      });
    } finally {
      setIsLoggingOut(false);
    }
  }

  async function finishLogout(discardPending) {
    setIsLoggingOut(true);
    let remoteLogoutError = null;
    try {
      if (user?.id) {
        await clearLocalAccountData(user.id, { discardPending });
      }
      if (token && navigator.onLine) {
        try {
          await logout();
        } catch (error) {
          remoteLogoutError = error;
        }
      }
      clearSession();
      useSyncStore.getState().resetSyncState();
      setLogoutDialogPendingCount(0);
      navigate('/login', { replace: true });
      setNotification(remoteLogoutError
        ? {
          type: 'error',
          message: 'Signed out on this device, but server sign-out could not be confirmed. The token remains valid until it expires.',
        }
        : {
          type: 'success',
          message: navigator.onLine
            ? 'You have been signed out and local workspace data was cleared.'
            : 'Signed out on this device while offline; server sign-out could not be confirmed.',
        });
    } finally {
      setIsLoggingOut(false);
    }
  }

  async function discardAndLogout() {
    setIsLoggingOut(true);
    try {
      await finishLogout(true);
    } catch (error) {
      setNotification({
        type: 'error',
        message: getApiErrorMessage(error, 'Could not clear local workspace data. You are still signed in.'),
      });
    } finally {
      setIsLoggingOut(false);
    }
  }

  return (
    <>
      <header className="app-navbar">
        <div style={{ display: 'flex', alignItems: 'center' }}>
          {onMenuClick && (
            <button
              className="mobile-menu"
              onClick={onMenuClick}
              aria-label="Toggle navigation"
              aria-expanded={isMenuOpen}
            >
              {isMenuOpen ? <X size={17} /> : <Menu size={17} />}
            </button>
          )}
          <Brand />
        </div>
        {!onMenuClick && (
          <nav className="navbar-links" aria-label="Main navigation">
            {user ? <Link to="/dashboard">Workspace</Link> : <a href="/#how-it-works">How it works</a>}
            {!user && <Link to="/dashboard">Workspace</Link>}
          </nav>
        )}
        <div className="navbar-actions">
          {user ? (
            <>
              <span className="navbar-user">{user.name}</span>
              <button className="button button-quiet" type="button" onClick={handleLogout} disabled={isLoggingOut}>
                {isLoggingOut ? 'Syncing before sign out…' : 'Log out'}
              </button>
            </>
          ) : (
            <>
              <Link className="button button-quiet" to="/login">Log in</Link>
              <Link className="button button-primary" to="/register">Get started <ArrowUpRight size={15} /></Link>
            </>
          )}
        </div>
      </header>
      {logoutDialogPendingCount > 0 && (
        <div className="dialog-backdrop">
          <section className="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="offline-logout-heading">
            <h2 id="offline-logout-heading">Offline changes are not synced</h2>
            <p>
              {logoutDialogPendingCount} change{logoutDialogPendingCount === 1 ? '' : 's'} have not been confirmed by the server.
              Stay signed in to retry, or discard the local copies before logging out.
            </p>
            <div className="workspace-form-actions">
              <button
                className="button button-outline"
                type="button"
                onClick={() => setLogoutDialogPendingCount(0)}
                disabled={isLoggingOut}
              >
                Stay signed in
              </button>
              <button
                className="button button-danger"
                type="button"
                onClick={discardAndLogout}
                disabled={isLoggingOut}
              >
                Discard changes and log out
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}

