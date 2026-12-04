import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { io as connectSocket } from 'socket.io-client';
import { MongoMemoryServer } from 'mongodb-memory-server';
import Device from '../src/models/Device.js';
import RevokedToken from '../src/models/RevokedToken.js';
import Snapshot from '../src/models/Snapshot.js';
import User from '../src/models/User.js';
import Workspace from '../src/models/Workspace.js';
import WorkspaceConflict from '../src/models/WorkspaceConflict.js';
import WorkspaceState from '../src/models/WorkspaceState.js';

const backendDirectory = fileURLToPath(new URL('../', import.meta.url));
const password = 'correct-horse-battery';
let mongo;
let backend;
let baseUrl;
let backendOutput = '';
let firstUser;
let firstToken;
let firstWorkspace;
let firstWorkspaceState;
let secondUser;
let secondToken;
let secondWorkspace;

async function findAvailablePort() {
  const probe = createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise((resolve, reject) => {
    probe.close((error) => error ? reject(error) : resolve());
  });
  return port;
}

async function request(path, { token, ...options } = {}) {
  const headers = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    ...options.headers,
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return fetch(`${baseUrl}/api${path}`, { ...options, headers });
}

function openSocket(token, deviceId, deviceName, origin) {
  return new Promise((resolve, reject) => {
    const socket = connectSocket(baseUrl, {
      auth: { token, deviceId, deviceName },
      reconnection: false,
      timeout: 3000,
      transports: ['websocket'],
      ...(origin ? { extraHeaders: { Origin: origin } } : {}),
    });
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', (error) => {
      socket.close();
      reject(error);
    });
  });
}

function emitWithAck(socket, event, payload) {
  return new Promise((resolve, reject) => {
    socket.timeout(3000).emit(event, payload, (error, result) => {
      if (error) {
        reject(error);
      } else {
        resolve(result);
      }
    });
  });
}

function onceSocketEvent(socket, event) {
  return new Promise((resolve) => socket.once(event, resolve));
}

async function createWorkspaceConflict(name, operationPrefix) {
  const workspaceResponse = await request('/workspaces', {
    method: 'POST',
    token: firstToken,
    body: JSON.stringify({ name }),
  });
  const workspace = (await workspaceResponse.json()).workspace;
  const baseState = {
    ...workspaceState(workspace.id, `${name} base`),
    workspaceTitle: name,
  };
  await request(`/workspaces/${workspace.id}/state`, {
    method: 'PUT',
    token: firstToken,
    headers: {
      'X-SyncSpace-Device-Id': 'device-local-0001',
      'X-SyncSpace-Device-Name': 'Local Laptop',
    },
    body: JSON.stringify({ revision: 0, state: baseState }),
  });
  const serverState = {
    ...baseState,
    workspaceTitle: `${name} server`,
    documentContent: `${name} server draft`,
    lastUpdatedAt: '2026-12-04T09:00:00.000Z',
  };
  await request(`/workspaces/${workspace.id}/state`, {
    method: 'PUT',
    token: firstToken,
    headers: {
      'X-SyncSpace-Device-Id': 'device-server-0002',
      'X-SyncSpace-Device-Name': 'Office Desktop',
    },
    body: JSON.stringify({ revision: 1, state: serverState }),
  });
  const localState = {
    ...baseState,
    workspaceTitle: `${name} local`,
    documentContent: `${name} local draft`,
    lastUpdatedAt: '2026-12-04T09:01:00.000Z',
  };
  const conflictResponse = await request(`/workspaces/${workspace.id}/state`, {
    method: 'PUT',
    token: firstToken,
    headers: {
      'X-SyncSpace-Device-Id': 'device-local-0001',
      'X-SyncSpace-Device-Name': 'Local Laptop',
    },
    body: JSON.stringify({
      revision: 1,
      state: localState,
      operationId: `${operationPrefix}-${workspace.id}`,
    }),
  });
  return { conflictResponse, localState, serverState, workspace };
}

function workspaceState(workspaceId, documentContent, lastUpdatedAt = '2026-12-04T08:00:00.000Z') {
  return {
    workspaceId,
    workspaceTitle: 'Research Hub',
    currentSection: 'document',
    documentContent,
    scrollPosition: 0,
    selectedItem: null,
    sidebarOpen: true,
    openPanel: 'details',
    notes: [{ id: 'note-1', content: 'Keep this note.' }],
    tasks: [{ id: 'task-1', text: 'Unfinished task', completed: false }],
    lastUpdatedAt,
  };
}

async function waitForHealth(timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  let lastError;

  while (Date.now() < deadline) {
    if (backend.exitCode !== null) {
      throw new Error(`Backend exited before becoming healthy.\n${backendOutput}`);
    }

    try {
      const response = await request('/health');
      if (response.ok) {
        return response;
      }
      lastError = new Error(`Health endpoint returned ${response.status}.`);
    } catch (error) {
      lastError = error;
    }

    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  throw new Error(`Backend did not become healthy: ${lastError}\n${backendOutput}`);
}

before(async () => {
  mongo = await MongoMemoryServer.create();
  const mongoUri = mongo.getUri('syncspace_test');
  await mongoose.connect(mongoUri);
  await Promise.all([
    User.init(),
    RevokedToken.init(),
    Snapshot.init(),
    Device.init(),
    Workspace.init(),
    WorkspaceConflict.init(),
    WorkspaceState.init(),
  ]);

  const port = await findAvailablePort();
  baseUrl = `http://127.0.0.1:${port}`;
  backend = spawn(process.execPath, ['src/server.js'], {
    cwd: backendDirectory,
    env: {
      ...process.env,
      CLIENT_ORIGIN: 'http://localhost:5173',
      JWT_SECRET: randomBytes(32).toString('hex'),
      MONGODB_URI: mongoUri,
      NODE_ENV: 'test',
      PORT: String(port),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  backend.stdout.setEncoding('utf8').on('data', (chunk) => { backendOutput += chunk; });
  backend.stderr.setEncoding('utf8').on('data', (chunk) => { backendOutput += chunk; });
  await waitForHealth();
});

after(async () => {
  if (backend && backend.exitCode === null && backend.signalCode === null) {
    backend.kill('SIGTERM');
    await once(backend, 'exit');
  }
  await mongoose.disconnect();
  await mongo?.stop();
});

test('backend starts, connects to MongoDB, and reports health', async () => {
  const response = await request('/health', { headers: { Origin: 'http://localhost:5173' } });
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(response.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  assert.equal(body.status, 'ok');
  assert.equal(body.database, 'connected');
  assert.ok(Number.isFinite(Date.parse(body.timestamp)));
});

test('registers a user without returning passwordHash', async () => {
  const response = await request('/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'First User', email: 'First.User@example.com', password }),
  });
  const body = await response.json();

  assert.equal(response.status, 201);
  assert.equal(body.user.email, 'first.user@example.com');
  assert.equal(typeof body.token, 'string');
  assert.equal(Object.hasOwn(body.user, 'passwordHash'), false);
  assert.equal(JSON.stringify(body).includes(password), false);
  firstUser = body.user;
  firstToken = body.token;
});

test('rejects registration with an existing email case-insensitively', async () => {
  const response = await request('/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'Duplicate User', email: 'FIRST.USER@example.com', password }),
  });
  assert.equal(response.status, 409);
});

test('stores a bcrypt password hash and never exposes it from authenticated APIs', async () => {
  const record = await User.findById(firstUser.id).select('+passwordHash').lean();
  assert.ok(record.passwordHash);
  assert.notEqual(record.passwordHash, password);
  assert.equal(await bcrypt.compare(password, record.passwordHash), true);

  const response = await request('/auth/me', { token: firstToken });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.user.id, firstUser.id);
  assert.equal(Object.hasOwn(body.user, 'passwordHash'), false);
  assert.equal(JSON.stringify(body).includes(record.passwordHash), false);
});

test('logs in with correct credentials and rejects incorrect credentials', async () => {
  const validResponse = await request('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'FIRST.USER@example.com', password }),
  });
  const validBody = await validResponse.json();
  assert.equal(validResponse.status, 200);
  assert.equal(validBody.user.id, firstUser.id);
  assert.equal(Object.hasOwn(validBody.user, 'passwordHash'), false);

  const invalidResponse = await request('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'first.user@example.com', password: 'wrong-password' }),
  });
  assert.equal(invalidResponse.status, 401);
  firstToken = validBody.token;
});

test('protects APIs from missing and invalid bearer tokens', async () => {
  assert.equal((await request('/auth/me')).status, 401);
  assert.equal((await request('/workspaces')).status, 401);
  assert.equal((await request('/workspaces', { token: 'not-a-valid-token' })).status, 401);
});

test('creates and lists only the authenticated user workspaces', async () => {
  const createResponse = await request('/workspaces', {
    method: 'POST',
    token: firstToken,
    body: JSON.stringify({ name: 'Research', description: 'Project notes' }),
  });
  const created = await createResponse.json();
  assert.equal(createResponse.status, 201);
  assert.equal(created.workspace.name, 'Research');
  assert.equal(Object.hasOwn(created.workspace, 'owner'), false);
  firstWorkspace = created.workspace;

  const listResponse = await request('/workspaces', { token: firstToken });
  const listBody = await listResponse.json();
  assert.equal(listResponse.status, 200);
  assert.deepEqual(listBody.workspaces.map(({ id }) => id), [firstWorkspace.id]);
});

test('fetches and updates one owned workspace', async () => {
  const fetchResponse = await request(`/workspaces/${firstWorkspace.id}`, { token: firstToken });
  assert.equal(fetchResponse.status, 200);
  assert.equal((await fetchResponse.json()).workspace.name, 'Research');

  const updateResponse = await request(`/workspaces/${firstWorkspace.id}`, {
    method: 'PATCH',
    token: firstToken,
    body: JSON.stringify({ name: 'Research Hub', description: 'Updated notes' }),
  });
  const updated = await updateResponse.json();
  assert.equal(updateResponse.status, 200);
  assert.equal(updated.workspace.name, 'Research Hub');
  assert.equal(updated.workspace.description, 'Updated notes');
});

test('captures initial workspace state, revisions, unchanged saves, and snapshots', async () => {
  const initialGet = await request(`/workspaces/${firstWorkspace.id}/state`, { token: firstToken });
  const initialBody = await initialGet.json();
  assert.equal(initialGet.status, 200);
  assert.equal(initialBody.revision, 0);
  assert.equal(initialBody.state, null);

  const initialState = workspaceState(firstWorkspace.id, 'First draft');
  const firstSave = await request(`/workspaces/${firstWorkspace.id}/state`, {
    method: 'PUT',
    token: firstToken,
    body: JSON.stringify({ revision: 0, state: initialState, operationId: 'offline-operation-1' }),
  });
  const firstSavedBody = await firstSave.json();
  assert.equal(firstSave.status, 200);
  assert.equal(firstSavedBody.revision, 1);
  assert.equal(firstSavedBody.state.documentContent, 'First draft');

  const duplicateSave = await request(`/workspaces/${firstWorkspace.id}/state`, {
    method: 'PUT',
    token: firstToken,
    body: JSON.stringify({ revision: 0, state: initialState, operationId: 'offline-operation-1' }),
  });
  assert.equal(duplicateSave.status, 200);
  assert.equal((await duplicateSave.json()).revision, 1);

  const unchangedSave = await request(`/workspaces/${firstWorkspace.id}/state`, {
    method: 'PUT',
    token: firstToken,
    body: JSON.stringify({ revision: 1, state: initialState }),
  });
  assert.equal((await unchangedSave.json()).revision, 1);

  const updatedState = workspaceState(firstWorkspace.id, 'Second draft', '2026-12-04T08:01:00.000Z');
  const secondSave = await request(`/workspaces/${firstWorkspace.id}/state`, {
    method: 'PUT',
    token: firstToken,
    body: JSON.stringify({ revision: 1, state: updatedState }),
  });
  const secondSavedBody = await secondSave.json();
  assert.equal(secondSave.status, 200);
  assert.equal(secondSavedBody.revision, 2);
  firstWorkspaceState = secondSavedBody.state;

  const delayedDuplicate = await request(`/workspaces/${firstWorkspace.id}/state`, {
    method: 'PUT',
    token: firstToken,
    body: JSON.stringify({ revision: 0, state: initialState, operationId: 'offline-operation-1' }),
  });
  assert.equal(delayedDuplicate.status, 200);
  assert.equal((await delayedDuplicate.json()).state.documentContent, 'Second draft');

  const fetched = await request(`/workspaces/${firstWorkspace.id}/state`, { token: firstToken });
  const fetchedBody = await fetched.json();
  assert.equal(fetchedBody.revision, 2);
  assert.equal(fetchedBody.state.documentContent, 'Second draft');

  const historyResponse = await request(`/workspaces/${firstWorkspace.id}/history`, { token: firstToken });
  const history = await historyResponse.json();
  assert.deepEqual(history.snapshots.map(({ revision }) => revision), [1]);
  assert.equal(history.snapshots[0].state.documentContent, 'First draft');
  assert.ok(history.snapshots[0].updatedAt);
});

test('rejects stale workspace revisions without overwriting newer state', async () => {
  const response = await request(`/workspaces/${firstWorkspace.id}/state`, {
    method: 'PUT',
    token: firstToken,
    body: JSON.stringify({
      revision: 1,
      state: workspaceState(firstWorkspace.id, 'Stale content'),
    }),
  });
  const body = await response.json();

  assert.equal(response.status, 409);
  assert.equal(body.details.currentRevision, 2);
  const current = await request(`/workspaces/${firstWorkspace.id}/state`, { token: firstToken });
  assert.equal((await current.json()).state.documentContent, 'Second draft');
});

test('preserves both conflict versions and supports server, local, and field-level resolution', async () => {
  const localConflict = await createWorkspaceConflict('Local Choice', 'local-choice');
  const localConflictBody = await localConflict.conflictResponse.json();
  assert.equal(localConflict.conflictResponse.status, 409);
  assert.equal(localConflictBody.details.currentRevision, 2);
  assert.ok(localConflictBody.details.conflictId);

  const detailResponse = await request(
    `/workspaces/${localConflict.workspace.id}/conflicts/${localConflictBody.details.conflictId}`,
    { token: firstToken },
  );
  const detail = (await detailResponse.json()).conflict;
  assert.equal(detail.status, 'open');
  assert.equal(detail.baseRevision, 1);
  assert.equal(detail.serverRevision, 2);
  assert.equal(detail.baseState.documentContent, 'Local Choice base');
  assert.equal(detail.serverState.documentContent, 'Local Choice server draft');
  assert.equal(detail.localState.documentContent, 'Local Choice local draft');

  const localResolution = await request(
    `/workspaces/${localConflict.workspace.id}/conflicts/${detail.id}/resolve`,
    {
      method: 'POST',
      token: firstToken,
      headers: {
        'X-SyncSpace-Device-Id': 'device-resolve-0003',
        'X-SyncSpace-Device-Name': 'Resolution Tablet',
      },
      body: JSON.stringify({ strategy: 'keep-local', localState: localConflict.localState }),
    },
  );
  const localResolved = await localResolution.json();
  assert.equal(localResolution.status, 200);
  assert.equal(localResolved.revision, 3);
  assert.equal(localResolved.state.documentContent, 'Local Choice local draft');
  assert.equal(localResolved.deviceName, 'Resolution Tablet');

  const localHistoryResponse = await request(`/workspaces/${localConflict.workspace.id}/history`, {
    token: firstToken,
  });
  const localHistory = await localHistoryResponse.json();
  assert.equal(localHistory.current.revision, 3);
  assert.equal(localHistory.current.deviceName, 'Resolution Tablet');
  assert.equal(localHistory.snapshots[0].revision, 2);
  assert.equal(localHistory.snapshots[0].deviceName, 'Office Desktop');

  const serverConflict = await createWorkspaceConflict('Server Choice', 'server-choice');
  const serverConflictBody = await serverConflict.conflictResponse.json();
  const serverResolution = await request(
    `/workspaces/${serverConflict.workspace.id}/conflicts/${serverConflictBody.details.conflictId}/resolve`,
    {
      method: 'POST',
      token: firstToken,
      body: JSON.stringify({ strategy: 'keep-server' }),
    },
  );
  const serverResolved = await serverResolution.json();
  assert.equal(serverResolution.status, 200);
  assert.equal(serverResolved.resolution, 'keep-server');
  assert.equal(serverResolved.revision, 2);
  assert.equal(serverResolved.state.documentContent, 'Server Choice server draft');
  assert.equal((await Workspace.findById(serverConflict.workspace.id).lean()).name, 'Server Choice server');

  const manualConflict = await createWorkspaceConflict('Manual Choice', 'manual-choice');
  const manualConflictBody = await manualConflict.conflictResponse.json();
  const manualResolution = await request(
    `/workspaces/${manualConflict.workspace.id}/conflicts/${manualConflictBody.details.conflictId}/resolve`,
    {
      method: 'POST',
      token: firstToken,
      body: JSON.stringify({
        strategy: 'manual',
        localState: manualConflict.localState,
        fieldChoices: { workspaceTitle: 'local', documentContent: 'server' },
      }),
    },
  );
  const manualResolved = await manualResolution.json();
  assert.equal(manualResolution.status, 200);
  assert.equal(manualResolved.state.workspaceTitle, 'Manual Choice local');
  assert.equal(manualResolved.state.documentContent, 'Manual Choice server draft');
  assert.equal(manualResolved.revision, 3);
});

test('allows only one concurrent conflict resolution to choose the saved version', async () => {
  const conflict = await createWorkspaceConflict('Concurrent Choice', 'concurrent-choice');
  const body = await conflict.conflictResponse.json();
  const path = `/workspaces/${conflict.workspace.id}/conflicts/${body.details.conflictId}/resolve`;
  const [serverResponse, localResponse] = await Promise.all([
    request(path, {
      method: 'POST',
      token: firstToken,
      body: JSON.stringify({ strategy: 'keep-server' }),
    }),
    request(path, {
      method: 'POST',
      token: firstToken,
      body: JSON.stringify({ strategy: 'keep-local', localState: conflict.localState }),
    }),
  ]);
  const results = await Promise.all([serverResponse.json(), localResponse.json()]);
  const savedConflict = await WorkspaceConflict.findById(body.details.conflictId).lean();
  const savedState = await WorkspaceState.findOne({ workspaceId: conflict.workspace.id }).lean();

  assert.ok([200, 409].includes(serverResponse.status));
  assert.ok([200, 409].includes(localResponse.status));
  assert.equal(savedConflict.status, 'resolved');
  if (savedConflict.resolution === 'keep-server') {
    assert.equal(savedState.revision, 2);
    assert.equal(savedState.state.documentContent, 'Concurrent Choice server draft');
  } else {
    assert.equal(savedConflict.resolution, 'keep-local');
    assert.equal(savedState.revision, 3);
    assert.equal(savedState.state.documentContent, 'Concurrent Choice local draft');
  }
  for (const result of results.filter((item) => item.resolution)) {
    assert.equal(result.resolution, 'keep-server');
  }
});

test('rejects another user from reading, updating, or deleting a workspace', async () => {
  const registration = await request('/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'Second User', email: 'second@example.com', password }),
  });
  const registered = await registration.json();
  secondUser = registered.user;
  secondToken = registered.token;

  const createResponse = await request('/workspaces', {
    method: 'POST',
    token: secondToken,
    body: JSON.stringify({ name: 'Private workspace' }),
  });
  secondWorkspace = (await createResponse.json()).workspace;

  for (const [method, body] of [
    ['GET', undefined],
    ['PATCH', JSON.stringify({ name: 'Stolen' })],
    ['DELETE', undefined],
  ]) {
    const response = await request(`/workspaces/${firstWorkspace.id}`, {
      method,
      token: secondToken,
      ...(body ? { body } : {}),
    });
    assert.equal(response.status, 404, `Expected ${method} to hide another user's workspace`);
  }

  const secondList = await request('/workspaces', { token: secondToken });
  assert.deepEqual((await secondList.json()).workspaces.map(({ id }) => id), [secondWorkspace.id]);
  assert.equal((await request(`/workspaces/${firstWorkspace.id}/state`, { token: secondToken })).status, 404);
  assert.equal((await request(`/workspaces/${firstWorkspace.id}/history`, { token: secondToken })).status, 404);
  assert.equal((await request('/devices', { token: secondToken })).status, 200);
  assert.ok(secondUser.id);
});

test('authenticates sockets, restricts workspace rooms, syncs updates, and tracks devices', async () => {
  await assert.rejects(openSocket('', 'invalid-device-001', 'Untrusted browser'), /Authentication required/);
  await assert.rejects(
    openSocket(firstToken, 'invalid-origin-001', 'Untrusted browser', 'https://not-allowed.example'),
    /websocket error|xhr poll error|Connection error/i,
  );

  const deviceOneId = 'socket-device-0001';
  const deviceTwoId = 'socket-device-0002';
  const deviceOne = await openSocket(firstToken, deviceOneId, 'Test Laptop');
  let deviceTwo;
  try {
    const connectedEvent = onceSocketEvent(deviceOne, 'device-connected');
    deviceTwo = await openSocket(firstToken, deviceTwoId, 'Test Tablet');
    const connectedDevice = await connectedEvent;
    assert.equal(connectedDevice.deviceId, deviceTwoId);
    assert.equal(connectedDevice.deviceName, 'Test Tablet');
    assert.ok(Number.isFinite(Date.parse(connectedDevice.lastSeen)));
    assert.equal((await emitWithAck(deviceOne, 'join-workspace', {
      workspaceId: firstWorkspace.id,
    })).ok, true);
    assert.equal((await emitWithAck(deviceTwo, 'join-workspace', {
      workspaceId: firstWorkspace.id,
    })).ok, true);

    const currentResponse = await request(`/workspaces/${firstWorkspace.id}/state`, { token: firstToken });
    const current = await currentResponse.json();
    const syncEvent = onceSocketEvent(deviceTwo, 'sync-response');
    await emitWithAck(deviceTwo, 'sync-request', {
      workspaceId: firstWorkspace.id,
      knownRevision: 0,
    });
    const syncResult = await syncEvent;
    assert.equal(syncResult.revision, current.revision);
    assert.equal(syncResult.hasChanges, true);
    assert.equal(Object.hasOwn(syncResult, 'state'), false);

    const deniedJoin = await emitWithAck(deviceTwo, 'join-workspace', {
      workspaceId: secondWorkspace.id,
    });
    assert.equal(deniedJoin.ok, false);
    assert.equal((await emitWithAck(deviceTwo, 'join-workspace', {
      workspaceId: 123,
    })).ok, false);

    const updateEvent = onceSocketEvent(deviceTwo, 'state-updated');
    const nextState = workspaceState(firstWorkspace.id, 'Socket delivered update');
    const updateResponse = await request(`/workspaces/${firstWorkspace.id}/state`, {
      method: 'PUT',
      token: firstToken,
      headers: {
        'X-SyncSpace-Device-Id': deviceOneId,
        'X-SyncSpace-Device-Name': 'Test Laptop',
      },
      body: JSON.stringify({ revision: current.revision, state: nextState }),
    });
    assert.equal(updateResponse.status, 200);
    const update = await updateEvent;
    assert.equal(update.revision, current.revision + 1);
    assert.equal(Object.hasOwn(update, 'state'), false);
    assert.equal(update.deviceId, deviceOneId);
    assert.equal(Object.hasOwn(update, 'token'), false);
    assert.equal(Object.hasOwn(update, 'email'), false);

    const devicesResponse = await request('/devices', { token: firstToken });
    const devices = (await devicesResponse.json()).devices;
    assert.ok(devices.some((device) => device.deviceId === deviceOneId && device.connectionStatus === 'connected'));
    assert.ok(devices.some((device) => device.deviceId === deviceTwoId && device.deviceName === 'Test Tablet'));

    assert.equal((await emitWithAck(deviceTwo, 'leave-workspace', {
      workspaceId: firstWorkspace.id,
    })).ok, true);
    assert.equal((await emitWithAck(deviceTwo, 'sync-request', {
      workspaceId: firstWorkspace.id,
      knownRevision: current.revision,
    })).ok, false);

    const disconnectedEvent = onceSocketEvent(deviceOne, 'device-disconnected');
    deviceTwo.disconnect();
    const disconnectedDevice = await disconnectedEvent;
    assert.equal(disconnectedDevice.deviceId, deviceTwoId);
    const refreshedDevices = (await (await request('/devices', { token: firstToken })).json()).devices;
    assert.ok(refreshedDevices.some((device) => (
      device.deviceId === deviceTwoId && device.connectionStatus === 'disconnected'
    )));
  } finally {
    deviceOne.disconnect();
    deviceTwo?.disconnect();
  }
});

test('deletes an owned workspace and no longer returns it', async () => {
  const deleteResponse = await request(`/workspaces/${firstWorkspace.id}`, {
    method: 'DELETE',
    token: firstToken,
  });
  assert.equal(deleteResponse.status, 200);

  const fetchResponse = await request(`/workspaces/${firstWorkspace.id}`, { token: firstToken });
  assert.equal(fetchResponse.status, 404);
  assert.ok(firstWorkspaceState);
});

test('logout revokes the active token for protected APIs', async () => {
  const socket = await openSocket(firstToken, 'logout-device-0001', 'Logout Test Browser');
  try {
    const disconnectEvent = onceSocketEvent(socket, 'disconnect');
    const logoutResponse = await request('/auth/logout', {
      method: 'POST',
      token: firstToken,
    });
    assert.equal(logoutResponse.status, 200);
    await disconnectEvent;
    assert.equal(socket.connected, false);
    assert.equal((await request('/auth/me', { token: firstToken })).status, 401);
    assert.equal((await request('/workspaces', { token: firstToken })).status, 401);
  } finally {
    socket.disconnect();
  }
});

test('returns 404 for unknown API routes and rejects disallowed CORS origins', async () => {
  assert.equal((await request('/not-a-route')).status, 404);
  const corsResponse = await request('/health', {
    headers: { Origin: 'https://not-allowed.example' },
  });
  assert.equal(corsResponse.status, 403);
});
