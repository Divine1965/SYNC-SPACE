# SyncSpace

SyncSpace is an intelligent cross-device workspace recovery application. It helps people resume unfinished work after refreshes, unexpected browser closures, network outages, or switching devices.

## Problem statement

Work is more than document text: it includes the active section, scroll location, selected item, notes, tasks, panels, and pending edits. A device or connection failure can otherwise lose that context or leave it unclear whether edits reached the server. SyncSpace persists the full editor state locally, queues offline operations, synchronizes revisioned changes, and preserves both sides of concurrent edits for explicit resolution.

## Features

- Authenticated accounts and private workspace CRUD.
- A responsive editor with autosaved title, document, notes, tasks, section, scroll position, selection, and panel state.
- IndexedDB/Dexie recovery after a refresh or interruption, with a dashboard showing recent local work, saved/synchronized times, queued operations, and cached versions.
- Offline editing of previously cached workspaces; ordered, bounded-retry synchronization with unique operation IDs.
- Revisioned snapshots and version restore.
- Authenticated Socket.IO rooms, device presence, reconnect revision checks, and conflict detection/resolution.
- A service-worker app shell for production offline startup.

## Screenshots

No screenshots are committed yet. Add verified captures under `docs/screenshots/` and link them here when available.

## Technology stack

- Frontend: React 18, Vite, Tailwind CSS, React Router, Zustand, Axios, Lucide React, Dexie/IndexedDB, Socket.IO client.
- Backend: Node.js, Express, Mongoose/MongoDB, Socket.IO, JWT, bcrypt.
- Tests: Vitest/Testing Library for the frontend; Node test runner, Socket.IO clients, and MongoDB Memory Server for backend integration tests.

## Architecture

The Vite SPA calls the Express REST API for authenticated reads/writes. The backend validates ownership and uses MongoDB revision compare-and-set for state changes; Socket.IO rooms publish revision/device metadata only. Clients fetch document state through REST. Dexie stores each account's cached workspaces, full editor state, saved version history, recovery pointer, and ordered outbox. Zustand exposes online, sync, conflict, and real-time connection status.

When opening an editor, SyncSpace records the last workspace for that account. The editor restores the latest local state when it has queued edits or the server cannot be reached; the state contains the last section, document, scroll offset, selected item, panels, notes, and tasks. A successful server response updates the cached revision and last-synchronized time. On reconnection, pending operations are replayed in order; duplicate operation IDs are idempotent, and stale revisions stop for conflict review rather than overwriting either side.

## Requirements

- Node.js 20.19+ or 22.12+
- npm
- MongoDB (local or hosted)

## Setup

Install each application independently:

```bash
cd backend
npm ci
cp .env.example .env
```

Set `MONGODB_URI` in `backend/.env` to your MongoDB connection string and replace `JWT_SECRET` with a secure random value (for example, generate one with `openssl rand -base64 32`). Do not use the example JWT value in a deployed environment.

In another terminal:

```bash
cd frontend
npm ci
cp .env.example .env
```

The frontend API base URL defaults to `http://localhost:5001/api`. Change `VITE_API_BASE_URL` in `frontend/.env` if the API runs elsewhere.

### Environment variables

| Variable | Application | Purpose |
| --- | --- | --- |
| `PORT` | Backend | HTTP port; defaults to `5001` locally. Render supplies this in production. |
| `NODE_ENV` | Backend | Runtime mode (`development`, `test`, or `production`). |
| `MONGODB_URI` | Backend | MongoDB connection string. Keep credentials in an ignored `.env` file or deployment secret manager. |
| `JWT_SECRET` | Backend | At least 32 characters of random secret material. Never commit it. |
| `JWT_EXPIRES_IN` | Backend | JWT lifetime; defaults to `7d`. |
| `CLIENT_ORIGIN` | Backend | Comma-separated exact browser origins allowed by HTTP CORS and Socket.IO, e.g. `http://localhost:5173`. |
| `VITE_API_BASE_URL` | Frontend | Public API URL including `/api`, e.g. `https://syncspace-api.onrender.com/api`. This is embedded in the frontend build and must not contain secrets. |

Production builds require an absolute HTTPS `VITE_API_BASE_URL` ending in `/api`, preventing a deployed bundle from silently targeting localhost. In production, `CLIENT_ORIGIN` must contain exact HTTPS origins without paths or trailing slashes.

## Run in development

Start the API:

```bash
cd backend
npm run dev
```

Start the client in a second terminal:

```bash
cd frontend
npm run dev
```

Vite prints the client URL (normally `http://localhost:5173`). The API listens on port `5001` by default. Check `GET http://localhost:5001/api/health` for service and database readiness.

## API

- `POST /api/auth/register` and `POST /api/auth/login` return a bearer token and a safe user profile.
- `GET /api/auth/me` returns the authenticated profile; `POST /api/auth/logout` revokes the active token.
- `GET`, `POST /api/workspaces` list and create the authenticated user's workspaces.
- `GET`, `PATCH`, `DELETE /api/workspaces/:workspaceId` access or manage an owned workspace. Other users receive `404`.
- `GET /api/workspaces/:workspaceId/state` reads the current saved editor state and revision.
- `PUT /api/workspaces/:workspaceId/state` saves editor state using `{ "revision": 0, "state": { ... }, "operationId": "..." }`. `operationId` is optional for online clients and is used by offline sync to make retries idempotent. Successful changes increment the revision; unchanged state does not create a revision. Stale revisions return `409` with the current revision.
- `GET /api/workspaces/:workspaceId/history` returns the current revision and up to 50 prior saved revisions, newest first, including the device that saved each version. The editor can restore a version by saving it as a new revision.
- `GET /api/workspaces/:workspaceId/conflicts/:conflictId` reads both preserved versions of a conflict. `POST` to the matching `/resolve` route with `{"strategy":"keep-server"}`, `{"strategy":"keep-local","localState":{...}}`, or `{"strategy":"manual","localState":{...},"fieldChoices":{"documentContent":"local"}}` explicitly chooses a resolution. Manual `fieldChoices` accept `server` or `local` per editor field. Concurrent resolutions are guarded; if the workspace advances, the API returns `409` and preserves the newer server version for review.
- `GET /api/devices` lists the authenticated user's registered devices and their last-seen/connection status.
- `GET /api/health` reports API and MongoDB readiness (`503` when the database is disconnected).
- Passwords are bcrypt-hashed. API profiles never include `passwordHash`.

## Database models

- `User`: normalized account identity and bcrypt password hash.
- `Workspace`: owner, name, description, and timestamps.
- `WorkspaceState`: current full editor state, user/workspace IDs, revision, update time, device attribution, and bounded processed-operation IDs.
- `Snapshot`: prior revision state and save/device metadata.
- `WorkspaceConflict`: base, server, and local state, prior server versions, and resolution status/choice.
- `Device`: user/device identity, display name, last-seen time, and connection status.
- `RevokedToken`: JWT IDs invalidated at logout.

### Real-time synchronization

The API server also hosts Socket.IO. The client authenticates the socket with the same bearer token used by REST and a device ID/name; allowed browser origins are controlled by the comma-separated `CLIENT_ORIGIN` setting. A socket can join a workspace room only after the server verifies that the authenticated user owns that workspace. `join-workspace`, `leave-workspace`, and `sync-request` payloads are validated, and logout revokes the token and disconnects that user's sockets.

On a successful state save, the server emits `state-updated` to authorized workspace-room members with the revision and device metadata only—not document content or credentials. Connected clients fetch missed content through the authenticated state API. Reconnecting clients rejoin and request a revision check. The server also emits `conflict-detected`/`conflict-resolved` notifications and user-scoped `device-connected`/`device-disconnected` presence events. A stale revision is retained as a conflict with its base, current server, and local states; neither side is silently overwritten. Offline queued changes remain pending until the user chooses a conflict resolution.

Presence counts currently live in the API process. A multi-instance deployment needs a shared Socket.IO adapter and shared presence tracking (for example, Redis) to coordinate rooms and device status across instances.

The workspace editor captures its section, document, scroll position, selected item, sidebar and panel state, notes, tasks, workspace title, and last-updated timestamp. Changes are debounced and saved automatically; title changes update the workspace record as well as editor state. The save indicator shows pending, saving, saved, or failed status. If a save fails, edits remain in the editor and can be retried.

## Production builds

```bash
cd frontend
VITE_API_BASE_URL=https://your-render-service.onrender.com/api npm run build
npm run preview
```

```bash
cd backend
npm start
```

Set `NODE_ENV=production`, `PORT`, `MONGODB_URI`, and `CLIENT_ORIGIN` in the backend deployment environment. Set `VITE_API_BASE_URL` to the deployed API URL before building the frontend; Vite environment variables are embedded at build time.

## Tests

```bash
cd frontend
npm test
```

```bash
cd backend
npm test
```

Backend integration tests start a temporary MongoDB instance. The MongoDB binary is downloaded on first use if it is not already cached.

## Project structure

```text
frontend/
  src/
    components/  Reusable navigation, loading, and error UI
    hooks/
    layouts/
    pages/
    offline/     Dexie recovery cache, version cache, and synchronization queue
    services/    Centralized Axios client
    store/       Zustand application UI state
    realtime/    Authenticated Socket.IO client and connection lifecycle
    utils/
backend/
  src/
    config/      Environment and MongoDB setup
    controllers/
    middleware/
    routes/
    realtime/    Authenticated Socket.IO rooms and presence
    services/
```

## Current scope

- `GET /api/health` reports API and MongoDB readiness (503 when MongoDB is not connected).
- The UI includes landing, registration, login, protected dashboard/workspace pages, and workspace CRUD.
- The protected workspace editor supports document editing, notes, tasks, context restoration, autosave, and revision history.
- Existing workspaces and editor state are cached in per-account IndexedDB storage. Edits are saved locally immediately and queued for synchronization in order.
- The editor distinguishes local persistence from server synchronization. A “Saved on device” state does not claim the server has received the change.
- Pending operations use unique IDs; the API recognizes retries so an acknowledged request is not applied twice. Changes are removed from the queue only after the state save and any workspace-title update are confirmed. Temporary failures retry a bounded number of times, then require a manual retry.
- Revision conflicts preserve the local queue and require an explicit “Apply local edits” action before replacing newer server state.
- The production build registers a service worker that caches the app shell and static assets after the first successful visit. Vite development mode does not register it.
- The editor uses authenticated Socket.IO rooms for revision notifications, device presence, and reconnect synchronization; document state is fetched over REST rather than included in socket broadcasts.
- Version history attributes saves to the registered device. Conflict resolution offers keep-server, keep-local, and per-field choices while preserving both versions for review.
- If authentication expires, pending changes remain isolated under that account and are not cleared; sign in again as the same user to resume syncing.
- Logging out first attempts synchronization. If pending edits remain, logout is blocked until the user either stays signed in or explicitly discards those local edits. Successful logout clears that account's IndexedDB cache. IndexedDB is not encrypted at rest.
- Offline mode supports editing cached existing workspaces; creating/deleting workspaces and loading uncached version history require a network connection. Previously loaded versions remain available from the local cache.

## Deployment preparation

Deployment is **not performed by this repository setup**. The project includes configuration to prepare deployments:

1. **MongoDB Atlas:** create a dedicated database user with only the permissions needed for the SyncSpace database, configure Atlas network access for the chosen Render service/plan, and use the Atlas connection string as `MONGODB_URI`. URL-encode special characters in the database user's password.
2. **Render backend:** create a Blueprint from the root [`render.yaml`](./render.yaml). Set `MONGODB_URI`, a newly generated `JWT_SECRET`, and `CLIENT_ORIGIN` in Render's environment/secrets UI. `PORT` is provided by Render; `/api/health` is configured as the health check.
3. **Vercel frontend:** create a project from this repository with the project root set to `frontend`. The [`frontend/vercel.json`](./frontend/vercel.json) configures the Vite build and SPA fallback. Set `VITE_API_BASE_URL` to the Render API URL ending in `/api`; set backend `CLIENT_ORIGIN` to the exact deployed Vercel origin (comma-separated if multiple origins are needed).
4. Deploy the backend and verify its health endpoint and Atlas connection, then deploy the frontend and test login, editor saves, Socket.IO connection, and recovery in the deployed origins. Preview origins must also be explicitly allowed if you use them.

`.gitignore` excludes `.env` files; only `.env.example` files should be shared, and they contain placeholders. A MongoDB URI with credentials was previously present in the backend example and has been replaced. **Rotate that database user's password/credentials in Atlas before using the cluster**, especially if that value was ever pushed to a remote repository. Do not copy secrets into source files, screenshots, issue reports, or commits.

