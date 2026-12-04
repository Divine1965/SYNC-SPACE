import Dexie from 'dexie';

export const offlineDb = new Dexie('syncspace-offline');

offlineDb.version(1).stores({
  workspaces: '&[userId+id], userId, id, updatedAt',
  workspaceStates: '&[userId+workspaceId], userId, workspaceId, serverRevision, localRevision',
  pendingChanges: '++sequence, &operationId, userId, workspaceId, attempts, [userId+workspaceId]',
});

offlineDb.version(2).stores({
  workspaces: '&[userId+id], userId, id, updatedAt',
  workspaceStates: '&[userId+workspaceId], userId, workspaceId, serverRevision, localRevision',
  pendingChanges: '++sequence, &operationId, userId, workspaceId, attempts, [userId+workspaceId]',
  workspaceHistory: '&[userId+workspaceId+id], [userId+workspaceId], userId, workspaceId, revision',
  recoverySessions: '&userId, currentWorkspaceId, updatedAt',
});

function createOperationId() {
  if (globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID();
  }
  return `op-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export async function cacheWorkspaces(userId, workspaces) {
  await offlineDb.transaction('rw', offlineDb.workspaces, offlineDb.pendingChanges, async () => {
    for (const workspace of workspaces) {
      const current = await offlineDb.workspaces.get([userId, workspace.id]);
      const pending = await offlineDb.pendingChanges
        .where('[userId+workspaceId]')
        .equals([userId, workspace.id])
        .toArray();
      const hasQueuedRename = pending.some((change) => change.workspaceNameChange);
      await offlineDb.workspaces.put({
        ...current,
        ...workspace,
        name: hasQueuedRename && current ? current.name : workspace.name,
        syncedName: workspace.name,
        userId,
        cachedAt: new Date().toISOString(),
      });
    }
  });
}

export async function cacheWorkspace(userId, workspace) {
  await cacheWorkspaces(userId, [workspace]);
  return offlineDb.workspaces.get([userId, workspace.id]);
}

export async function getLocalWorkspace(userId, workspaceId) {
  return offlineDb.workspaces.get([userId, workspaceId]);
}

export async function listLocalWorkspaces(userId) {
  return (await offlineDb.workspaces.where('userId').equals(userId).sortBy('updatedAt')).reverse();
}

export async function listLocalRecoveryItems(userId) {
  const [workspaces, states, pendingChanges, history] = await Promise.all([
    offlineDb.workspaces.where('userId').equals(userId).toArray(),
    offlineDb.workspaceStates.where('userId').equals(userId).toArray(),
    offlineDb.pendingChanges.where('userId').equals(userId).toArray(),
    offlineDb.workspaceHistory.where('userId').equals(userId).toArray(),
  ]);
  const statesByWorkspace = new Map(states.map((record) => [record.workspaceId, record]));
  const pendingByWorkspace = new Map();
  const versionsByWorkspace = new Map();
  for (const change of pendingChanges) {
    pendingByWorkspace.set(
      change.workspaceId,
      (pendingByWorkspace.get(change.workspaceId) ?? 0) + 1,
    );
  }
  for (const version of history) {
    versionsByWorkspace.set(
      version.workspaceId,
      (versionsByWorkspace.get(version.workspaceId) ?? 0) + 1,
    );
  }

  return workspaces.map((workspace) => {
    const stateRecord = statesByWorkspace.get(workspace.id);
    const pendingCount = pendingByWorkspace.get(workspace.id) ?? 0;
    return {
      ...workspace,
      hasLocalState: Boolean(stateRecord),
      state: stateRecord?.state ?? null,
      lastSavedAt: stateRecord?.lastLocalSavedAt ?? stateRecord?.updatedAt ?? null,
      lastSyncedAt: stateRecord?.lastSyncedAt ?? null,
      serverRevision: stateRecord?.serverRevision ?? 0,
      localRevision: stateRecord?.localRevision ?? 0,
      pendingCount,
      availableVersionCount: versionsByWorkspace.get(workspace.id) ?? 0,
      lastModifiedAt: stateRecord?.lastLocalSavedAt
        ?? stateRecord?.updatedAt
        ?? workspace.updatedAt
        ?? workspace.cachedAt
        ?? null,
    };
  }).sort((left, right) => (
    Date.parse(right.lastModifiedAt ?? '') - Date.parse(left.lastModifiedAt ?? '')
  ));
}

export async function setCurrentWorkspace(userId, workspaceId) {
  await offlineDb.recoverySessions.put({
    userId,
    currentWorkspaceId: workspaceId,
    updatedAt: new Date().toISOString(),
  });
}

export async function getCurrentWorkspaceId(userId) {
  const session = await offlineDb.recoverySessions.get(userId);
  return session?.currentWorkspaceId ?? null;
}

export async function cacheWorkspaceHistory(userId, workspaceId, versions) {
  return offlineDb.transaction('rw', offlineDb.workspaceHistory, async () => {
    const workspaceVersions = offlineDb.workspaceHistory
      .where('[userId+workspaceId]')
      .equals([userId, workspaceId]);
    await workspaceVersions.delete();
    if (versions.length) {
      await offlineDb.workspaceHistory.bulkPut(versions.map((version) => ({
        ...version,
        userId,
        workspaceId,
      })));
    }
  });
}

export async function getLocalWorkspaceHistory(userId, workspaceId) {
  return offlineDb.workspaceHistory
    .where('[userId+workspaceId]')
    .equals([userId, workspaceId])
    .sortBy('revision')
    .then((versions) => versions.reverse());
}

export async function cacheWorkspaceState(userId, workspaceId, response) {
  return offlineDb.transaction(
    'rw',
    offlineDb.workspaceStates,
    offlineDb.pendingChanges,
    async () => {
      const key = [userId, workspaceId];
      const existing = await offlineDb.workspaceStates.get(key);
      const pendingCount = await offlineDb.pendingChanges
        .where('[userId+workspaceId]')
        .equals(key)
        .count();

      if (pendingCount > 0 && existing) {
        return { ...existing, pendingCount };
      }

      const record = {
        ...existing,
        userId,
        workspaceId,
        state: response.state,
        serverRevision: response.revision,
        localRevision: existing?.localRevision ?? 0,
        lastSyncedAt: response.updatedAt ?? existing?.lastSyncedAt ?? null,
        lastLocalSavedAt: existing?.lastLocalSavedAt ?? response.updatedAt ?? null,
        updatedAt: new Date().toISOString(),
        pendingCount: 0,
      };
      await offlineDb.workspaceStates.put(record);
      return record;
    },
  );
}

export async function getLocalWorkspaceState(userId, workspaceId) {
  return offlineDb.workspaceStates.get([userId, workspaceId]);
}

export async function saveLocalWorkspaceState(userId, workspaceId, state) {
  return offlineDb.transaction(
    'rw',
    offlineDb.workspaces,
    offlineDb.workspaceStates,
    offlineDb.pendingChanges,
    async () => {
      const key = [userId, workspaceId];
      const workspace = await offlineDb.workspaces.get([userId, workspaceId]);
      if (!workspace) {
        throw new Error('This workspace is not available in local storage.');
      }
      const currentState = await offlineDb.workspaceStates.get(key);
      if (currentState && JSON.stringify(currentState.state) === JSON.stringify(state)) {
        return { ...currentState, queued: false };
      }

      const queuedChanges = await offlineDb.pendingChanges
        .where('[userId+workspaceId]')
        .equals(key)
        .toArray();
      const tail = queuedChanges.sort((left, right) => left.sequence - right.sequence).at(-1);
      const canCoalesce = tail && !tail.sending && tail.attempts === 0;
      const precedingChanges = canCoalesce
        ? queuedChanges.filter((change) => change.sequence !== tail.sequence)
        : queuedChanges;
      const syncBaseName = precedingChanges.at(-1)?.state.workspaceTitle
        ?? workspace.syncedName
        ?? workspace.name;
      const workspaceNameChange = syncBaseName !== state.workspaceTitle;
      const operationId = canCoalesce ? tail.operationId : createOperationId();
      const operation = {
        ...(canCoalesce ? tail : {}),
        operationId,
        userId,
        workspaceId,
        state,
        workspaceNameChange,
        attempts: 0,
        sending: false,
        createdAt: new Date().toISOString(),
      };
      if (canCoalesce) {
        await offlineDb.pendingChanges.update(tail.sequence, operation);
      } else {
        await offlineDb.pendingChanges.add(operation);
      }

      const pendingCount = await offlineDb.pendingChanges
        .where('[userId+workspaceId]')
        .equals(key)
        .count();
      const record = {
        ...currentState,
        userId,
        workspaceId,
        state,
        serverRevision: currentState?.serverRevision ?? 0,
        localRevision: (currentState?.localRevision ?? 0) + 1,
        lastSyncedAt: currentState?.lastSyncedAt ?? null,
        lastLocalSavedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        pendingCount,
      };
      await offlineDb.workspaceStates.put(record);
      if (workspaceNameChange) {
        await offlineDb.workspaces.put({
          ...workspace,
          name: state.workspaceTitle,
          updatedAt: record.updatedAt,
        });
      }
      return { ...record, queued: true, operationId };
    },
  );
}

export async function getPendingChanges(userId) {
  return offlineDb.pendingChanges.where('userId').equals(userId).sortBy('sequence');
}

export async function countPendingChanges(userId) {
  return offlineDb.pendingChanges.where('userId').equals(userId).count();
}

export async function countPendingWorkspaceChanges(userId, workspaceId) {
  return offlineDb.pendingChanges
    .where('[userId+workspaceId]')
    .equals([userId, workspaceId])
    .count();
}

export async function updatePendingChange(sequence, updates) {
  await offlineDb.pendingChanges.update(sequence, updates);
}

export async function acknowledgePendingChange(operation, response) {
  return offlineDb.transaction(
    'rw',
    offlineDb.workspaces,
    offlineDb.workspaceStates,
    offlineDb.pendingChanges,
    async () => {
      const pending = await offlineDb.pendingChanges.get(operation.sequence);
      if (!pending || pending.operationId !== operation.operationId) {
        return offlineDb.pendingChanges.where('userId').equals(operation.userId).count();
      }

      await offlineDb.pendingChanges.delete(operation.sequence);
      const key = [operation.userId, operation.workspaceId];
      const remainingWorkspaceChanges = await offlineDb.pendingChanges
        .where('[userId+workspaceId]')
        .equals(key)
        .count();
      const currentState = await offlineDb.workspaceStates.get(key);
      if (currentState) {
        await offlineDb.workspaceStates.put({
          ...currentState,
          state: remainingWorkspaceChanges === 0 ? operation.state : currentState.state,
          serverRevision: response.revision,
          localRevision: currentState.localRevision,
          lastSyncedAt: response.updatedAt ?? new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          pendingCount: remainingWorkspaceChanges,
        });
      }

      if (operation.workspaceNameChange) {
        const workspace = await offlineDb.workspaces.get([operation.userId, operation.workspaceId]);
        if (workspace) {
          await offlineDb.workspaces.put({
            ...workspace,
            syncedName: operation.state.workspaceTitle,
          });
        }
      }
      return offlineDb.pendingChanges.where('userId').equals(operation.userId).count();
    },
  );
}

export async function applyConflictResolution(userId, workspaceId, response) {
  return offlineDb.transaction(
    'rw',
    offlineDb.workspaces,
    offlineDb.workspaceStates,
    offlineDb.pendingChanges,
    async () => {
      const key = [userId, workspaceId];
      await offlineDb.pendingChanges
        .where('[userId+workspaceId]')
        .equals(key)
        .delete();
      const currentState = await offlineDb.workspaceStates.get(key);
      const now = new Date().toISOString();
      const stateRecord = {
        ...currentState,
        userId,
        workspaceId,
        state: response.state,
        serverRevision: response.revision,
        localRevision: (currentState?.localRevision ?? 0) + 1,
        lastSyncedAt: response.updatedAt ?? now,
        lastLocalSavedAt: now,
        updatedAt: now,
        pendingCount: 0,
      };
      await offlineDb.workspaceStates.put(stateRecord);
      const workspace = await offlineDb.workspaces.get(key);
      if (workspace) {
        await offlineDb.workspaces.put({
          ...workspace,
          name: response.state?.workspaceTitle ?? workspace.name,
          syncedName: response.state?.workspaceTitle ?? workspace.syncedName ?? workspace.name,
          updatedAt: now,
        });
      }
      return stateRecord;
    },
  );
}

export async function deleteLocalWorkspace(userId, workspaceId) {
  return offlineDb.transaction(
    'rw',
    offlineDb.workspaces,
    offlineDb.workspaceStates,
    offlineDb.pendingChanges,
    offlineDb.workspaceHistory,
    offlineDb.recoverySessions,
    async () => {
      const pendingCount = await offlineDb.pendingChanges
        .where('[userId+workspaceId]')
        .equals([userId, workspaceId])
        .count();
      if (pendingCount > 0) {
        throw new Error('Sync or discard pending workspace changes before deleting it.');
      }
      await offlineDb.workspaces.delete([userId, workspaceId]);
      await offlineDb.workspaceStates.delete([userId, workspaceId]);
      await offlineDb.workspaceHistory
        .where('[userId+workspaceId]')
        .equals([userId, workspaceId])
        .delete();
      const session = await offlineDb.recoverySessions.get(userId);
      if (session?.currentWorkspaceId === workspaceId) {
        await offlineDb.recoverySessions.put({
          ...session,
          currentWorkspaceId: null,
          updatedAt: new Date().toISOString(),
        });
      }
    },
  );
}

export async function clearLocalAccountData(userId, { discardPending = false } = {}) {
  await offlineDb.transaction(
    'rw',
    offlineDb.workspaces,
    offlineDb.workspaceStates,
    offlineDb.pendingChanges,
    offlineDb.workspaceHistory,
    offlineDb.recoverySessions,
    async () => {
      const pendingCount = await offlineDb.pendingChanges.where('userId').equals(userId).count();
      if (pendingCount > 0 && !discardPending) {
        throw new Error('Pending offline changes must sync or be explicitly discarded before logout.');
      }
      await Promise.all([
        offlineDb.workspaces.where('userId').equals(userId).delete(),
        offlineDb.workspaceStates.where('userId').equals(userId).delete(),
        offlineDb.pendingChanges.where('userId').equals(userId).delete(),
        offlineDb.workspaceHistory.where('userId').equals(userId).delete(),
        offlineDb.recoverySessions.delete(userId),
      ]);
    },
  );
}
