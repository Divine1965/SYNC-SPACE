import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import mongoose from 'mongoose';
import asyncHandler from '../middleware/asyncHandler.js';
import Snapshot from '../models/Snapshot.js';
import Workspace from '../models/Workspace.js';
import WorkspaceConflict from '../models/WorkspaceConflict.js';
import WorkspaceState from '../models/WorkspaceState.js';
import { findOwnedWorkspace } from '../services/workspaceAccess.js';
import AppError from '../utils/AppError.js';
import { workspaceRoom } from '../realtime/rooms.js';

const SECTIONS = new Set(['document', 'notes', 'tasks']);
const PANELS = new Set([null, 'details', 'history']);
const MAX_SCROLL_POSITION = 10_000_000;
const MAX_DOCUMENT_LENGTH = 200_000;
const MERGEABLE_FIELDS = [
  'workspaceTitle',
  'currentSection',
  'documentContent',
  'scrollPosition',
  'selectedItem',
  'sidebarOpen',
  'openPanel',
  'notes',
  'tasks',
];

function requestDevice(request) {
  const deviceId = request.get('x-syncspace-device-id');
  const deviceName = request.get('x-syncspace-device-name');
  return {
    deviceId: typeof deviceId === 'string' && /^[\w-]{8,128}$/.test(deviceId) ? deviceId : null,
    deviceName: typeof deviceName === 'string' && deviceName.trim() && deviceName.trim().length <= 100
      ? deviceName.trim()
      : null,
  };
}

function validateState(value, workspaceId) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new AppError(400, 'Workspace state must be an object.');
  }

  if (value.workspaceId !== workspaceId) {
    throw new AppError(400, 'Workspace state must match the requested workspace.');
  }
  if (typeof value.workspaceTitle !== 'string' || !value.workspaceTitle.trim() || value.workspaceTitle.length > 100) {
    throw new AppError(400, 'Workspace title must be between 1 and 100 characters.');
  }
  if (!SECTIONS.has(value.currentSection)) {
    throw new AppError(400, 'Workspace section is invalid.');
  }
  if (typeof value.documentContent !== 'string' || value.documentContent.length > MAX_DOCUMENT_LENGTH) {
    throw new AppError(400, 'Document content must be a string no longer than 200000 characters.');
  }
  if (
    !Number.isFinite(value.scrollPosition)
    || value.scrollPosition < 0
    || value.scrollPosition > MAX_SCROLL_POSITION
  ) {
    throw new AppError(400, 'Scroll position is invalid.');
  }
  if (value.selectedItem !== null && typeof value.selectedItem !== 'string') {
    throw new AppError(400, 'Selected item is invalid.');
  }
  if (typeof value.sidebarOpen !== 'boolean' || !PANELS.has(value.openPanel)) {
    throw new AppError(400, 'Workspace panel state is invalid.');
  }
  if (!Array.isArray(value.notes) || value.notes.length > 500) {
    throw new AppError(400, 'Workspace notes are invalid.');
  }
  const notes = value.notes.map((note) => {
    if (
      !note
      || typeof note.id !== 'string'
      || typeof note.content !== 'string'
      || note.content.length > 20_000
    ) {
      throw new AppError(400, 'A workspace note is invalid.');
    }
    return { id: note.id, content: note.content };
  });
  if (!Array.isArray(value.tasks) || value.tasks.length > 500) {
    throw new AppError(400, 'Workspace tasks are invalid.');
  }
  const tasks = value.tasks.map((task) => {
    if (
      !task
      || typeof task.id !== 'string'
      || typeof task.text !== 'string'
      || task.text.length > 2_000
      || typeof task.completed !== 'boolean'
    ) {
      throw new AppError(400, 'A workspace task is invalid.');
    }
    return { id: task.id, text: task.text, completed: task.completed };
  });
  if (typeof value.lastUpdatedAt !== 'string' || !Number.isFinite(Date.parse(value.lastUpdatedAt))) {
    throw new AppError(400, 'Workspace update timestamp is invalid.');
  }

  return {
    workspaceId,
    workspaceTitle: value.workspaceTitle.trim(),
    currentSection: value.currentSection,
    documentContent: value.documentContent,
    scrollPosition: value.scrollPosition,
    selectedItem: value.selectedItem,
    sidebarOpen: value.sidebarOpen,
    openPanel: value.openPanel,
    notes,
    tasks,
    lastUpdatedAt: value.lastUpdatedAt,
  };
}

function stateResponse(workspaceId, record) {
  return {
    workspaceId,
    revision: record?.revision ?? 0,
    state: record?.state ?? null,
    updatedAt: record?.updatedAt ?? null,
    deviceId: record?.deviceId ?? null,
    deviceName: record?.deviceName ?? null,
  };
}

async function claimConflict(conflictRecord, strategy) {
  const staleResolution = new Date(Date.now() - 60_000);
  const claimed = await WorkspaceConflict.findOneAndUpdate(
    {
      _id: conflictRecord._id,
      $or: [
        { status: 'open' },
        { status: 'resolving', updatedAt: { $lt: staleResolution } },
      ],
    },
    { $set: { status: 'resolving', resolution: strategy } },
    { new: true },
  );
  if (!claimed) {
    throw new AppError(409, 'This conflict is already being resolved. Refresh its status and try again.');
  }
  return claimed;
}

async function refreshConflictServerVersion(conflictRecord, record) {
  if (record && record.revision !== conflictRecord.serverRevision) {
    conflictRecord.previousServerVersions.push({
      revision: conflictRecord.serverRevision,
      state: conflictRecord.serverState,
      deviceId: conflictRecord.serverDeviceId,
      deviceName: conflictRecord.serverDeviceName,
      capturedAt: new Date(),
    });
    conflictRecord.serverRevision = record.revision;
    conflictRecord.serverState = record.state;
    conflictRecord.serverDeviceId = record.deviceId;
    conflictRecord.serverDeviceName = record.deviceName;
  }
  conflictRecord.status = 'open';
  conflictRecord.resolution = null;
  await conflictRecord.save();
}

async function createWorkspaceConflict(request, {
  workspaceId,
  userId,
  baseRevision,
  localState,
  operationId,
  current,
}) {
  const id = new mongoose.Types.ObjectId(workspaceId);
  const ownerId = new mongoose.Types.ObjectId(userId);
  const device = requestDevice(request);
  const conflictKey = operationId ?? randomUUID();
  const baseSnapshot = baseRevision > 0
    ? await Snapshot.findOne({ workspaceId: id, userId: ownerId, revision: baseRevision }).lean()
    : null;
  const conflictRecord = await WorkspaceConflict.findOneAndUpdate(
    { workspaceId: id, conflictKey },
    {
      $setOnInsert: {
        workspaceId: id,
        userId: ownerId,
        operationId: operationId ?? null,
        conflictKey,
        baseRevision,
        baseState: baseSnapshot?.state ?? null,
        serverRevision: current?.revision ?? 0,
        serverState: current?.state ?? null,
        serverDeviceId: current?.deviceId ?? null,
        serverDeviceName: current?.deviceName ?? null,
        localState,
        localDeviceId: device.deviceId,
        localDeviceName: device.deviceName,
        status: 'open',
      },
    },
    { upsert: true, new: true, runValidators: true },
  );
  const conflictId = conflictRecord._id.toString();
  request.app.get('io')?.to(workspaceRoom(workspaceId)).emit('conflict-detected', {
    workspaceId,
    conflictId,
    baseRevision,
    serverRevision: current?.revision ?? 0,
  });
  throw new AppError(
    409,
    'Workspace state changed in another session.',
    { currentRevision: current?.revision ?? 0, conflictId },
  );
}

export const getWorkspaceState = asyncHandler(async (request, response) => {
  await findOwnedWorkspace(request.params.workspaceId, request.auth.userId);
  const record = await WorkspaceState.findOne({
    workspaceId: request.params.workspaceId,
    userId: request.auth.userId,
  }).lean();

  return response.json(stateResponse(request.params.workspaceId, record));
});

export const saveWorkspaceState = asyncHandler(async (request, response) => {
  const { workspaceId } = request.params;
  const { userId } = request.auth;
  const { revision, state: incomingState, operationId } = request.body ?? {};
  const device = requestDevice(request);

  await findOwnedWorkspace(workspaceId, userId);
  if (!Number.isInteger(revision) || revision < 0) {
    throw new AppError(400, 'A non-negative workspace revision is required.');
  }
  if (operationId !== undefined && (
    typeof operationId !== 'string'
    || !operationId.trim()
    || operationId.length > 128
  )) {
    throw new AppError(400, 'Operation ID must be a non-empty string no longer than 128 characters.');
  }
  const state = validateState(incomingState, workspaceId);
  const id = new mongoose.Types.ObjectId(workspaceId);
  const ownerId = new mongoose.Types.ObjectId(userId);
  const current = await WorkspaceState.findOne({ workspaceId: id, userId: ownerId });
  const currentRevision = current?.revision ?? 0;

  if (operationId && current?.processedOperations.includes(operationId)) {
    return response.json(stateResponse(workspaceId, current));
  }
  if (operationId && await WorkspaceConflict.exists({
    workspaceId: id,
    userId: ownerId,
    operationId,
    status: 'resolved',
  })) {
    return response.json(stateResponse(workspaceId, current));
  }
  if (currentRevision !== revision) {
    await createWorkspaceConflict(request, {
      workspaceId,
      userId,
      baseRevision: revision,
      localState: state,
      operationId,
      current,
    });
  }
  if (current && isDeepStrictEqual(current.state, state)) {
    if (!operationId) {
      return response.json(stateResponse(workspaceId, current));
    }

    const unchanged = await WorkspaceState.findOneAndUpdate(
      { workspaceId: id, userId: ownerId, revision },
      {
        $push: {
          processedOperations: {
            $each: [operationId],
            $slice: -512,
          },
        },
      },
      { new: true },
    );
    if (unchanged) {
      return response.json(stateResponse(workspaceId, unchanged));
    }
    const latest = await WorkspaceState.findOne({ workspaceId: id, userId: ownerId });
    if (latest?.processedOperations.includes(operationId)) {
      return response.json(stateResponse(workspaceId, latest));
    }
    throw conflict(latest?.revision ?? 0);
  }

  if (current) {
    await Snapshot.updateOne(
      { workspaceId: id, revision: current.revision },
      {
        $setOnInsert: {
          workspaceId: id,
          userId: ownerId,
          revision: current.revision,
          state: current.state,
          savedAt: current.updatedAt,
          deviceId: current.deviceId,
          deviceName: current.deviceName,
        },
      },
      { upsert: true },
    );
  }

  let updated;
  try {
    updated = await WorkspaceState.findOneAndUpdate(
      { workspaceId: id, userId: ownerId, revision },
      {
        $set: {
          state,
          updatedAt: new Date(),
          deviceId: device.deviceId,
          deviceName: device.deviceName,
        },
        $setOnInsert: { workspaceId: id, userId: ownerId },
        $inc: { revision: 1 },
        ...(operationId ? {
          $push: {
            processedOperations: {
              $each: [operationId],
              $slice: -512,
            },
          },
        } : {}),
      },
      {
        new: true,
        upsert: true,
        runValidators: true,
        setDefaultsOnInsert: false,
      },
    );
  } catch (error) {
    if (error.code !== 11000) {
      throw error;
    }
    const latest = await WorkspaceState.findOne({ workspaceId: id, userId: ownerId });
    if (operationId && latest?.processedOperations.includes(operationId)) {
      return response.json(stateResponse(workspaceId, latest));
    }
    await createWorkspaceConflict(request, {
      workspaceId,
      userId,
      baseRevision: revision,
      localState: state,
      operationId,
      current: latest,
    });
  }

  if (!updated) {
    const latest = await WorkspaceState.findOne({ workspaceId: id, userId: ownerId });
    if (operationId && latest?.processedOperations.includes(operationId)) {
      return response.json(stateResponse(workspaceId, latest));
    }
    await createWorkspaceConflict(request, {
      workspaceId,
      userId,
      baseRevision: revision,
      localState: state,
      operationId,
      current: latest,
    });
  }

  request.app.get('io')?.to(workspaceRoom(workspaceId)).emit('state-updated', {
    workspaceId,
    revision: updated.revision,
    updatedAt: updated.updatedAt,
    deviceId: updated.deviceId,
    deviceName: updated.deviceName,
  });
  return response.json(stateResponse(workspaceId, updated));
});

export const getWorkspaceHistory = asyncHandler(async (request, response) => {
  const { workspaceId } = request.params;
  await findOwnedWorkspace(workspaceId, request.auth.userId);
  const { userId } = request.auth;
  const [record, snapshots] = await Promise.all([
    WorkspaceState.findOne({ workspaceId, userId }).lean(),
    Snapshot.find({
    workspaceId,
    userId,
    })
      .sort({ revision: -1 })
      .limit(50)
      .lean(),
  ]);

  return response.json({
    current: record ? {
      id: `current-${record.revision}`,
      revision: record.revision,
      state: record.state,
      updatedAt: record.updatedAt,
      deviceId: record.deviceId ?? null,
      deviceName: record.deviceName ?? null,
      current: true,
    } : null,
    snapshots: snapshots.map((snapshot) => ({
      id: snapshot._id.toString(),
      revision: snapshot.revision,
      state: snapshot.state,
      updatedAt: snapshot.savedAt,
      deviceId: snapshot.deviceId ?? null,
      deviceName: snapshot.deviceName ?? null,
    })),
  });
});

export const getWorkspaceConflict = asyncHandler(async (request, response) => {
  const { workspaceId, conflictId } = request.params;
  const { userId } = request.auth;
  await findOwnedWorkspace(workspaceId, userId);
  if (!mongoose.isValidObjectId(conflictId)) {
    throw new AppError(400, 'Conflict ID is invalid.');
  }
  const conflictRecord = await WorkspaceConflict.findOne({
    _id: conflictId,
    workspaceId,
    userId,
  }).lean();
  if (!conflictRecord) {
    throw new AppError(404, 'Workspace conflict not found.');
  }
  return response.json({
    conflict: {
      id: conflictRecord._id.toString(),
      workspaceId,
      operationId: conflictRecord.operationId,
      baseRevision: conflictRecord.baseRevision,
      baseState: conflictRecord.baseState,
      serverRevision: conflictRecord.serverRevision,
      serverState: conflictRecord.serverState,
      serverDeviceName: conflictRecord.serverDeviceName,
      previousServerVersions: conflictRecord.previousServerVersions,
      localState: conflictRecord.localState,
      resolutionLocalState: conflictRecord.resolutionLocalState,
      localDeviceName: conflictRecord.localDeviceName,
      status: conflictRecord.status,
      resolution: conflictRecord.resolution,
      createdAt: conflictRecord.createdAt,
    },
  });
});

export const resolveWorkspaceConflict = asyncHandler(async (request, response) => {
  const { workspaceId, conflictId } = request.params;
  const { userId } = request.auth;
  const { strategy, fieldChoices, localState: submittedLocalState } = request.body ?? {};
  const device = requestDevice(request);
  await findOwnedWorkspace(workspaceId, userId);
  if (!mongoose.isValidObjectId(conflictId)) {
    throw new AppError(400, 'Conflict ID is invalid.');
  }
  if (!['keep-server', 'keep-local', 'manual'].includes(strategy)) {
    throw new AppError(400, 'Conflict resolution strategy is invalid.');
  }

  const id = new mongoose.Types.ObjectId(workspaceId);
  const ownerId = new mongoose.Types.ObjectId(userId);
  const conflictRecord = await WorkspaceConflict.findOne({
    _id: conflictId,
    workspaceId: id,
    userId: ownerId,
  });
  if (!conflictRecord) {
    throw new AppError(404, 'Workspace conflict not found.');
  }

  let record = await WorkspaceState.findOne({ workspaceId: id, userId: ownerId });
  if (conflictRecord.status === 'resolved') {
    return response.json({
      ...stateResponse(workspaceId, record),
      resolution: conflictRecord.resolution,
    });
  }
  if ((record?.revision ?? 0) !== conflictRecord.serverRevision) {
    await refreshConflictServerVersion(conflictRecord, record);
    throw new AppError(409, 'Workspace changed again. Review the latest server version before resolving.', {
      currentRevision: record?.revision ?? 0,
    });
  }

  if (strategy === 'keep-server') {
    await claimConflict(conflictRecord, strategy);
    if (conflictRecord.operationId && record) {
      const acknowledged = await WorkspaceState.findOneAndUpdate(
        { workspaceId: id, userId: ownerId, revision: record.revision },
        {
          $push: {
            processedOperations: {
              $each: [conflictRecord.operationId],
              $slice: -512,
            },
          },
        },
        { new: true },
      );
      if (!acknowledged) {
        const latest = await WorkspaceState.findOne({ workspaceId: id, userId: ownerId });
        await refreshConflictServerVersion(conflictRecord, latest);
        throw new AppError(409, 'Workspace changed again. Review the latest server version before resolving.', {
          currentRevision: latest?.revision ?? 0,
        });
      }
      record = acknowledged;
    }
    if (record?.state?.workspaceTitle) {
      await Workspace.findOneAndUpdate(
        { _id: id, owner: ownerId },
        { $set: { name: record.state.workspaceTitle } },
      );
    }
    conflictRecord.status = 'resolved';
    conflictRecord.resolution = strategy;
    conflictRecord.resolvedAt = new Date();
    await conflictRecord.save();
    request.app.get('io')?.to(workspaceRoom(workspaceId)).emit('conflict-resolved', {
      workspaceId,
      conflictId,
      strategy,
      revision: record?.revision ?? 0,
    });
    return response.json({
      ...stateResponse(workspaceId, record),
      resolution: strategy,
    });
  }

  let state;
  const latestLocalState = submittedLocalState === undefined
    ? conflictRecord.localState
    : validateState(submittedLocalState, workspaceId);
  if (strategy === 'keep-local') {
    state = { ...latestLocalState };
  } else {
    if (
      !fieldChoices
      || typeof fieldChoices !== 'object'
      || Array.isArray(fieldChoices)
      || Object.keys(fieldChoices).some((field) => !MERGEABLE_FIELDS.includes(field))
      || Object.values(fieldChoices).some((choice) => !['server', 'local'].includes(choice))
    ) {
      throw new AppError(400, 'Manual conflict choices are invalid.');
    }
    state = { ...(conflictRecord.serverState ?? latestLocalState) };
    for (const [field, choice] of Object.entries(fieldChoices)) {
      if (choice === 'local') {
        state[field] = latestLocalState[field];
      }
    }
  }
  state.workspaceId = workspaceId;
  state.lastUpdatedAt = new Date().toISOString();
  state = validateState(state, workspaceId);

  if (record) {
    await Snapshot.updateOne(
      { workspaceId: id, revision: record.revision },
      {
        $setOnInsert: {
          workspaceId: id,
          userId: ownerId,
          revision: record.revision,
          state: record.state,
          savedAt: record.updatedAt,
          deviceId: record.deviceId,
          deviceName: record.deviceName,
        },
      },
      { upsert: true },
    );
  }

  await claimConflict(conflictRecord, strategy);
  if (submittedLocalState !== undefined) {
    conflictRecord.resolutionLocalState = latestLocalState;
  }
  const revisionFilter = {
    workspaceId: id,
    userId: ownerId,
    revision: record?.revision ?? 0,
  };
  const updated = await WorkspaceState.findOneAndUpdate(
    revisionFilter,
    {
      $set: {
        state,
        updatedAt: new Date(),
        deviceId: device.deviceId,
        deviceName: device.deviceName,
      },
      $inc: { revision: 1 },
      ...(conflictRecord.operationId ? {
        $addToSet: { processedOperations: conflictRecord.operationId },
      } : {}),
      $setOnInsert: { workspaceId: id, userId: ownerId },
    },
    { new: true, runValidators: true, upsert: !record, setDefaultsOnInsert: false },
  );
  if (!updated) {
    const latest = await WorkspaceState.findOne({ workspaceId: id, userId: ownerId });
    await refreshConflictServerVersion(conflictRecord, latest);
    throw new AppError(409, 'Workspace changed again. Review the latest server version before resolving.', {
      currentRevision: latest?.revision ?? 0,
    });
  }

  await Workspace.findOneAndUpdate(
    { _id: id, owner: ownerId },
    { $set: { name: state.workspaceTitle } },
  );
  conflictRecord.status = 'resolved';
  conflictRecord.resolution = strategy;
  conflictRecord.resolvedAt = new Date();
  await conflictRecord.save();

  const saved = stateResponse(workspaceId, updated);
  request.app.get('io')?.to(workspaceRoom(workspaceId)).emit('state-updated', {
    workspaceId,
    revision: updated.revision,
    updatedAt: updated.updatedAt,
    deviceId: updated.deviceId,
    deviceName: updated.deviceName,
  });
  request.app.get('io')?.to(workspaceRoom(workspaceId)).emit('conflict-resolved', {
    workspaceId,
    conflictId,
    strategy,
    revision: updated.revision,
  });
  return response.json({ ...saved, resolution: strategy });
});
