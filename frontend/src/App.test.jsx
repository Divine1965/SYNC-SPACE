import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App.jsx';
import api from './services/api.js';
import * as authService from './services/authService.js';
import * as workspaceService from './services/workspaceService.js';
import useAppStore from './store/useAppStore.js';
import {
  cacheWorkspace,
  cacheWorkspaceHistory,
  cacheWorkspaceState,
  countPendingChanges,
  getLocalWorkspace,
  getLocalWorkspaceState,
  getCurrentWorkspaceId,
  getPendingChanges,
  offlineDb,
  saveLocalWorkspaceState,
  setCurrentWorkspace,
} from './offline/database.js';
import useSyncStore from './store/useSyncStore.js';

vi.mock('./services/authService.js', () => ({
  getCurrentUser: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
  register: vi.fn(),
}));

vi.mock('./services/workspaceService.js', () => ({
  createWorkspace: vi.fn(),
  deleteWorkspace: vi.fn(),
  getWorkspaceConflict: vi.fn(),
  getWorkspaceHistory: vi.fn(),
  getWorkspace: vi.fn(),
  getWorkspaceState: vi.fn(),
  listDevices: vi.fn(),
  listWorkspaces: vi.fn(),
  resolveWorkspaceConflict: vi.fn(),
  saveWorkspaceState: vi.fn(),
  updateWorkspace: vi.fn(),
}));

vi.mock('./realtime/useWorkspaceRealtime.js', () => ({
  default: vi.fn(),
}));

const user = { id: 'user-id', name: 'Test User', email: 'test@example.com' };
const sampleWorkspace = {
  id: 'workspace-id',
  name: 'Test workspace',
  description: 'A project space',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};
const savedWorkspaceState = {
  workspaceId: sampleWorkspace.id,
  workspaceTitle: sampleWorkspace.name,
  currentSection: 'document',
  documentContent: 'Draft from the last session.',
  scrollPosition: 0,
  selectedItem: null,
  sidebarOpen: true,
  openPanel: 'details',
  notes: [],
  tasks: [],
  lastUpdatedAt: '2026-01-02T00:00:00.000Z',
};

function renderAt(pathname) {
  return render(
    <MemoryRouter initialEntries={[pathname]}>
      <App />
    </MemoryRouter>,
  );
}

function authenticate() {
  useAppStore.setState({
    authStatus: 'authenticated',
    token: 'test-token',
    user,
  });
}

beforeEach(async () => {
  window.sessionStorage.clear();
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
  useSyncStore.getState().resetSyncState();
  useAppStore.setState({
    authStatus: 'anonymous',
    token: null,
    user: null,
    notification: null,
    isSidebarOpen: false,
  });
  vi.clearAllMocks();
  await offlineDb.transaction(
    'rw',
    offlineDb.workspaces,
    offlineDb.workspaceStates,
    offlineDb.pendingChanges,
    offlineDb.workspaceHistory,
    offlineDb.recoverySessions,
    async () => {
      await Promise.all([
        offlineDb.workspaces.clear(),
        offlineDb.workspaceStates.clear(),
        offlineDb.pendingChanges.clear(),
        offlineDb.workspaceHistory.clear(),
        offlineDb.recoverySessions.clear(),
      ]);
    },
  );
  workspaceService.listWorkspaces.mockResolvedValue([]);
  workspaceService.getWorkspace.mockResolvedValue(sampleWorkspace);
  workspaceService.getWorkspaceState.mockResolvedValue({
    workspaceId: sampleWorkspace.id,
    revision: 3,
    localRevision: 0,
    state: savedWorkspaceState,
    updatedAt: '2026-01-02T00:00:00.000Z',
  });
  workspaceService.getWorkspaceHistory.mockResolvedValue([]);
  workspaceService.listDevices.mockResolvedValue([]);
  workspaceService.createWorkspace.mockResolvedValue(sampleWorkspace);
  workspaceService.updateWorkspace.mockResolvedValue(sampleWorkspace);
  workspaceService.deleteWorkspace.mockResolvedValue({ message: 'Workspace deleted.' });
  workspaceService.saveWorkspaceState.mockResolvedValue({
    workspaceId: sampleWorkspace.id,
    revision: 4,
    state: savedWorkspaceState,
    updatedAt: '2026-01-02T00:00:00.000Z',
  });
  await cacheWorkspace(user.id, sampleWorkspace);
  await cacheWorkspaceState(user.id, sampleWorkspace.id, {
    workspaceId: sampleWorkspace.id,
    revision: 3,
    localRevision: 0,
    state: savedWorkspaceState,
    updatedAt: '2026-01-02T00:00:00.000Z',
  });
});

afterEach(() => {
  vi.useRealTimers();
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
});

describe('authentication routes and forms', () => {
  it.each([
    ['/', /Your work/],
    ['/login', 'Welcome back'],
    ['/register', 'Create your account'],
  ])('renders the public page at %s', (pathname, heading) => {
    renderAt(pathname);
    expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument();
  });

  it.each(['/dashboard', '/workspace/workspace-id'])(
    'redirects protected page %s to login when the user has no session',
    async (pathname) => {
      renderAt(pathname);
      expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    },
  );

  it('logs out from the authenticated navigation', async () => {
    const userEventInstance = userEvent.setup();
    authService.logout.mockResolvedValue({ message: 'You have been logged out.' });
    authenticate();
    renderAt('/dashboard');

    await userEventInstance.click(await screen.findByRole('button', { name: 'Log out' }));
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    expect(authService.logout).toHaveBeenCalledOnce();
    expect(useAppStore.getState().token).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('signed out');
  });

  it('requires explicit discard before logging out with unsynchronized offline edits', async () => {
    const userEventInstance = userEvent.setup();
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    authenticate();
    await saveLocalWorkspaceState(user.id, sampleWorkspace.id, {
      ...savedWorkspaceState,
      documentContent: 'Pending offline draft',
    });
    renderAt('/dashboard');

    await userEventInstance.click(await screen.findByRole('button', { name: 'Log out' }));
    expect(await screen.findByRole('heading', { name: 'Offline changes are not synced' })).toBeInTheDocument();
    expect(authService.logout).not.toHaveBeenCalled();
    expect(await countPendingChanges(user.id)).toBe(1);

    await userEventInstance.click(screen.getByRole('button', { name: 'Discard changes and log out' }));
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    expect(await countPendingChanges(user.id)).toBe(0);
    expect(await getLocalWorkspace(user.id, sampleWorkspace.id)).toBeUndefined();
  });

  it('shows workspace loading errors and allows retrying', async () => {
    const userEventInstance = userEvent.setup();
    workspaceService.listWorkspaces
      .mockRejectedValueOnce({ response: { data: { message: 'Service unavailable.' } } })
      .mockResolvedValueOnce([]);
    authenticate();
    renderAt('/dashboard');

    expect(await screen.findByRole('alert')).toHaveTextContent('Service unavailable.');
    await userEventInstance.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'No workspaces to show' })).toBeInTheDocument();
    expect(workspaceService.listWorkspaces).toHaveBeenCalledTimes(2);
  });

  it('adds the bearer token to Axios requests and clears it on unauthorized responses', async () => {
    authenticate();
    const successfulAdapter = vi.fn(async (config) => ({
      config,
      data: { ok: true },
      headers: {},
      status: 200,
      statusText: 'OK',
    }));
    await api.get('/test', { adapter: successfulAdapter });
    expect(successfulAdapter.mock.calls[0][0].headers.Authorization).toBe('Bearer test-token');

    const unauthorizedAdapter = vi.fn(async (config) => {
      throw { config, response: { status: 401, data: {} } };
    });
    await expect(api.get('/private', { adapter: unauthorizedAdapter })).rejects.toBeDefined();
    expect(useAppStore.getState().token).toBeNull();
  });

  it('registers from the form and opens the dashboard', async () => {
    const userEventInstance = userEvent.setup();
    authService.register.mockResolvedValue({ user, token: 'registered-token' });
    renderAt('/register');

    await userEventInstance.type(screen.getByLabelText('Name'), user.name);
    await userEventInstance.type(screen.getByLabelText('Email address'), user.email);
    await userEventInstance.type(screen.getByLabelText('Password'), 'secure-password');
    await userEventInstance.click(screen.getByRole('button', { name: 'Create account' }));

    expect(authService.register).toHaveBeenCalledWith({
      name: user.name,
      email: user.email,
      password: 'secure-password',
    });
    expect(await screen.findByRole('heading', { name: 'Your workspace' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Account created successfully.');
    expect(useAppStore.getState().token).toBe('registered-token');
  });

  it('shows registration API errors without navigating', async () => {
    const userEventInstance = userEvent.setup();
    authService.register.mockRejectedValue({
      response: { data: { message: 'An account with that email already exists.' } },
    });
    renderAt('/register');

    await userEventInstance.type(screen.getByLabelText('Name'), user.name);
    await userEventInstance.type(screen.getByLabelText('Email address'), user.email);
    await userEventInstance.type(screen.getByLabelText('Password'), 'secure-password');
    await userEventInstance.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('An account with that email already exists.');
    expect(screen.getByRole('heading', { name: 'Create your account' })).toBeInTheDocument();
  });

  it('logs in from the form and reports success', async () => {
    const userEventInstance = userEvent.setup();
    authService.login.mockResolvedValue({ user, token: 'login-token' });
    renderAt('/login');

    await userEventInstance.type(screen.getByLabelText('Email address'), user.email);
    await userEventInstance.type(screen.getByLabelText('Password'), 'secure-password');
    await userEventInstance.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(authService.login).toHaveBeenCalledWith({
      email: user.email,
      password: 'secure-password',
    });
    expect(await screen.findByRole('heading', { name: 'Your workspace' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Signed in successfully.');
  });

  it('shows incorrect-credential errors on the login form', async () => {
    const userEventInstance = userEvent.setup();
    authService.login.mockRejectedValue({
      response: { data: { message: 'Email or password is incorrect.' } },
    });
    renderAt('/login');

    await userEventInstance.type(screen.getByLabelText('Email address'), user.email);
    await userEventInstance.type(screen.getByLabelText('Password'), 'wrong-password');
    await userEventInstance.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Email or password is incorrect.');
  });
});

describe('protected workspace pages', () => {
  it('renders the dashboard after authentication', async () => {
    authenticate();
    renderAt('/dashboard');
    expect(await screen.findByRole('heading', { name: 'No workspaces to show' })).toBeInTheDocument();
    expect(screen.getByText(/syncs to your other authorized devices when online/i)).toBeInTheDocument();
  });

  it('opens the recovery dashboard at the app root for an authenticated user', async () => {
    authenticate();
    workspaceService.listWorkspaces.mockResolvedValue([]);
    renderAt('/');

    expect(await screen.findByRole('heading', { name: 'Your workspace' })).toBeInTheDocument();
  });

  it('shows locally recoverable context, pending changes, cached versions, and resume location', async () => {
    authenticate();
    await saveLocalWorkspaceState(user.id, sampleWorkspace.id, {
      ...savedWorkspaceState,
      currentSection: 'tasks',
      scrollPosition: 280,
      selectedItem: 'task-7',
      tasks: [{ id: 'task-7', text: 'Recover this task', completed: false }],
    });
    await setCurrentWorkspace(user.id, sampleWorkspace.id);
    await cacheWorkspaceHistory(user.id, sampleWorkspace.id, [
      { id: 'current-3', revision: 3, state: savedWorkspaceState, current: true },
      { id: 'snapshot-2', revision: 2, state: { ...savedWorkspaceState, documentContent: 'Earlier draft' } },
    ]);
    workspaceService.listWorkspaces.mockResolvedValue([sampleWorkspace]);
    renderAt('/dashboard');

    const recoverySection = await screen.findByRole('region', { name: 'Pick up where you left off' });
    await screen.findByRole('heading', { level: 3, name: 'Test workspace' });
    expect(await getCurrentWorkspaceId(user.id)).toBe(sampleWorkspace.id);
    expect(recoverySection).toHaveTextContent('Last section: tasks');
    expect(recoverySection).toHaveTextContent('Pending 1');
    expect(recoverySection).toHaveTextContent('Available versions 2');
    expect(recoverySection).toHaveTextContent('Last saved');
    expect(recoverySection).toHaveTextContent('Last synced');
    expect(within(recoverySection).getByRole('link', { name: 'Restore workspace' }))
      .toHaveAttribute('href', `/workspace/${sampleWorkspace.id}`);
    expect(screen.getByRole('link', { name: 'Resume last workspace' }))
      .toHaveAttribute('href', `/workspace/${sampleWorkspace.id}`);
  });

  it('shows the dashboard loading state while workspaces are being fetched', async () => {
    let resolveWorkspaces;
    workspaceService.listWorkspaces.mockReturnValue(new Promise((resolve) => {
      resolveWorkspaces = resolve;
    }));
    authenticate();
    renderAt('/dashboard');

    expect(screen.getByRole('status')).toHaveTextContent('Loading your workspaces…');
    resolveWorkspaces([]);
    expect(await screen.findByRole('heading', { name: 'No workspaces to show' })).toBeInTheDocument();
  });

  it('creates and deletes a workspace with success feedback', async () => {
    const userEventInstance = userEvent.setup();
    workspaceService.createWorkspace.mockResolvedValue(sampleWorkspace);
    authenticate();
    renderAt('/dashboard');

    await userEventInstance.click(await screen.findByRole('button', { name: 'Create workspace' }));
    await userEventInstance.type(screen.getByLabelText('Workspace name'), sampleWorkspace.name);
    await userEventInstance.type(screen.getByLabelText(/Description/), sampleWorkspace.description);
    await userEventInstance.click(screen.getByRole('button', { name: 'Create workspace' }));

    expect(await screen.findByRole('heading', { level: 2, name: sampleWorkspace.name })).toBeInTheDocument();
    expect(workspaceService.createWorkspace).toHaveBeenCalledWith({
      name: sampleWorkspace.name,
      description: sampleWorkspace.description,
    });
    expect(screen.getByRole('status')).toHaveTextContent(`${sampleWorkspace.name} was created.`);

    await userEventInstance.click(screen.getByRole('button', { name: `Delete ${sampleWorkspace.name}` }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Delete workspace?');
    await userEventInstance.click(screen.getByRole('button', { name: 'Delete workspace' }));

    await waitFor(() => expect(workspaceService.deleteWorkspace).toHaveBeenCalledWith(sampleWorkspace.id));
    expect(await screen.findByRole('heading', { name: 'No workspaces to show' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(`${sampleWorkspace.name} was deleted.`);
  });

  it('restores editor state, navigates sections, and manages notes and tasks', async () => {
    const userEventInstance = userEvent.setup();
    authenticate();
    renderAt(`/workspace/${sampleWorkspace.id}`);

    expect(await screen.findByRole('heading', { name: 'Working document' })).toBeInTheDocument();
    expect(await getCurrentWorkspaceId(user.id)).toBe(sampleWorkspace.id);
    expect(screen.getByLabelText('Document content')).toHaveValue('Draft from the last session.');
    expect(screen.getByRole('status')).toHaveTextContent('local r0');
    expect(screen.getByText('Last synchronized').parentElement)
      .toHaveTextContent(new Date('2026-01-02T00:00:00.000Z').toLocaleString());

    await userEventInstance.click(screen.getByRole('button', { name: 'Notes' }));
    await userEventInstance.click(screen.getByRole('button', { name: 'Add your first note' }));
    await userEventInstance.type(screen.getByLabelText('Note 1 content'), 'Remember this detail.');
    expect(screen.getByLabelText('Note 1 content')).toHaveValue('Remember this detail.');

    await userEventInstance.click(screen.getByRole('button', { name: 'Tasks' }));
    await userEventInstance.type(screen.getByRole('textbox', { name: 'New task' }), 'Review the draft');
    await userEventInstance.click(screen.getByRole('button', { name: 'Add task' }));
    expect(screen.getByRole('checkbox', { name: 'Mark Review the draft complete' })).toBeInTheDocument();
    await waitFor(async () => {
      expect((await getLocalWorkspaceState(user.id, sampleWorkspace.id)).state.tasks).toHaveLength(1);
    });
  });

  it('automatically updates the workspace title and saves editor state', async () => {
    const updatedWorkspace = { ...sampleWorkspace, name: 'Updated workspace' };
    workspaceService.updateWorkspace.mockResolvedValue(updatedWorkspace);
    authenticate();
    renderAt(`/workspace/${sampleWorkspace.id}`);

    fireEvent.change(await screen.findByRole('textbox', { name: 'Workspace title' }), {
      target: { value: updatedWorkspace.name },
    });
    await waitFor(async () => {
      expect(await countPendingChanges(user.id)).toBeGreaterThan(0);
    }, { timeout: 1500 });
    expect(navigator.onLine).toBe(true);
    expect((await getPendingChanges(user.id))[0].workspaceNameChange).toBe(true);
    await waitFor(() => {
      expect(workspaceService.saveWorkspaceState).toHaveBeenCalled();
    }, { timeout: 2500 });
    await waitFor(() => {
      expect(workspaceService.updateWorkspace).toHaveBeenCalledWith(sampleWorkspace.id, {
        name: updatedWorkspace.name,
      });
    }, { timeout: 2500 });
  });
});

describe('API client configuration', () => {
  it('uses the configured default API origin and request timeout', () => {
    expect(api.defaults.baseURL).toBe('http://localhost:5001/api');
    expect(api.defaults.timeout).toBe(10000);
  });
});
