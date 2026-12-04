import { create } from 'zustand';

function getStoredToken() {
  return typeof window === 'undefined' ? null : window.sessionStorage.getItem('syncspace-token');
}

function getStoredUser() {
  if (typeof window === 'undefined') {
    return null;
  }
  const value = window.sessionStorage.getItem('syncspace-user');
  if (!value) {
    return null;
  }
  try {
    const user = JSON.parse(value);
    if (typeof user.id === 'string' && typeof user.name === 'string' && typeof user.email === 'string') {
      return user;
    }
  } catch {
    window.sessionStorage.removeItem('syncspace-user');
  }
  return null;
}

const initialToken = getStoredToken();
const initialUser = getStoredUser();

const useAppStore = create((set) => ({
  isSidebarOpen: false,
  authStatus: initialToken ? 'loading' : 'anonymous',
  token: initialToken,
  user: initialUser,
  notification: null,
  setSidebarOpen: (isSidebarOpen) => set({ isSidebarOpen }),
  setAuthStatus: (authStatus) => set({ authStatus }),
  setAuthenticatedUser: (user) => {
    window.sessionStorage.setItem('syncspace-user', JSON.stringify(user));
    set({ user, authStatus: 'authenticated' });
  },
  setSession: (user, token) => {
    window.sessionStorage.setItem('syncspace-token', token);
    window.sessionStorage.setItem('syncspace-user', JSON.stringify(user));
    set({ user, token, authStatus: 'authenticated' });
  },
  clearSession: () => {
    window.sessionStorage.removeItem('syncspace-token');
    window.sessionStorage.removeItem('syncspace-user');
    set({
      user: null,
      token: null,
      authStatus: 'anonymous',
      isSidebarOpen: false,
    });
  },
  setNotification: (notification) => set({ notification }),
  clearNotification: () => set({ notification: null }),
}));

export default useAppStore;
