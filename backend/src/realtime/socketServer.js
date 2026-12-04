import jwt from 'jsonwebtoken';
import { Server } from 'socket.io';
import env from '../config/env.js';
import Device from '../models/Device.js';
import RevokedToken from '../models/RevokedToken.js';
import User from '../models/User.js';
import WorkspaceState from '../models/WorkspaceState.js';
import { findOwnedWorkspace, assertWorkspaceId } from '../services/workspaceAccess.js';
import logError from '../utils/logError.js';
import { userRoom, workspaceRoom } from './rooms.js';

const WORKSPACE_ID_PATTERN = /^[\da-f]{24}$/i;
const DEVICE_ID_PATTERN = /^[\w-]{8,128}$/;
const activeDeviceConnections = new Map();

function acknowledge(callback, result) {
  if (typeof callback === 'function') {
    callback(result);
  }
}

function deviceConnectionKey(userId, deviceId) {
  return `${userId}:${deviceId}`;
}

function validPayload(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validateWorkspacePayload(payload, allowedKeys = ['workspaceId']) {
  if (
    !validPayload(payload)
    || typeof payload.workspaceId !== 'string'
    || !WORKSPACE_ID_PATTERN.test(payload.workspaceId)
    || Object.keys(payload).some((key) => !allowedKeys.includes(key))
  ) {
    throw new Error('Workspace ID is invalid.');
  }
}

function socketFailure(error) {
  return {
    ok: false,
    error: error.statusCode === 404
      ? 'Workspace not found.'
      : error.message || 'Socket request failed.',
  };
}

async function verifySocketSession(socket) {
  const { userId, jti, expiresAt } = socket.data.auth;
  if (expiresAt <= Math.floor(Date.now() / 1000)) {
    throw new Error('Authentication has expired.');
  }
  if (await RevokedToken.exists({ jti, expiresAt: { $gt: new Date() } })) {
    throw new Error('Authentication has been revoked.');
  }
  if (!await User.exists({ _id: userId })) {
    throw new Error('Authentication is no longer valid.');
  }
}

async function authorizeWorkspace(socket, workspaceId) {
  assertWorkspaceId(workspaceId);
  await verifySocketSession(socket);
  await findOwnedWorkspace(workspaceId, socket.data.auth.userId);
}

async function sendSyncResponse(socket, payload, callback) {
  try {
    if (!await socket.data.deviceRegistration) {
      throw new Error('Device connection is no longer active.');
    }
    validateWorkspacePayload(payload, ['workspaceId', 'knownRevision']);
    await authorizeWorkspace(socket, payload.workspaceId);
    if (!socket.data.workspaceRooms.has(payload.workspaceId)) {
      throw new Error('Join the workspace before requesting synchronization.');
    }
    if (!Number.isInteger(payload.knownRevision) || payload.knownRevision < 0) {
      throw new Error('Workspace revision is invalid.');
    }

    const record = await WorkspaceState.findOne({
      workspaceId: payload.workspaceId,
      userId: socket.data.auth.userId,
    }).lean();
    const result = {
      workspaceId: payload.workspaceId,
      revision: record?.revision ?? 0,
      updatedAt: record?.updatedAt ?? null,
      deviceId: record?.deviceId ?? null,
      deviceName: record?.deviceName ?? null,
      hasChanges: (record?.revision ?? 0) > payload.knownRevision,
    };
    socket.emit('sync-response', result);
    acknowledge(callback, { ok: true, ...result });
    await Device.updateOne(
      { userId: socket.data.auth.userId, deviceId: socket.data.deviceId },
      { $set: { lastSeen: new Date() } },
    );
  } catch (error) {
    acknowledge(callback, socketFailure(error));
  }
}

export function attachSocketServer(httpServer) {
  const io = new Server(httpServer, {
    allowRequest(request, callback) {
      const origin = request.headers.origin;
      callback(null, !origin || env.clientOrigins.includes(origin));
    },
    cors: {
      origin(origin, callback) {
        if (!origin || env.clientOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(new Error('Origin is not allowed by CORS.'));
      },
      methods: ['GET', 'POST'],
    },
    connectionStateRecovery: {
      maxDisconnectionDuration: 2 * 60 * 1000,
      skipMiddlewares: false,
    },
  });

  io.use(async (socket, next) => {
    try {
      const { token, deviceId, deviceName } = socket.handshake.auth ?? {};
      if (
        typeof token !== 'string'
        || !DEVICE_ID_PATTERN.test(deviceId)
        || typeof deviceName !== 'string'
        || !deviceName.trim()
        || deviceName.trim().length > 100
      ) {
        throw new Error('Authentication and device details are required.');
      }

      const payload = jwt.verify(token, env.jwtSecret, {
        algorithms: ['HS256'],
        audience: 'syncspace-client',
        issuer: 'syncspace-api',
      });
      if (
        typeof payload === 'string'
        || typeof payload.sub !== 'string'
        || typeof payload.jti !== 'string'
        || typeof payload.exp !== 'number'
      ) {
        throw new Error('Authentication is invalid.');
      }
      if (await RevokedToken.exists({ jti: payload.jti, expiresAt: { $gt: new Date() } })) {
        throw new Error('Authentication has been revoked.');
      }
      if (!await User.exists({ _id: payload.sub })) {
        throw new Error('Authentication is no longer valid.');
      }

      socket.data.auth = {
        userId: payload.sub,
        jti: payload.jti,
        expiresAt: payload.exp,
      };
      socket.data.deviceId = deviceId;
      socket.data.deviceName = deviceName.trim();
      socket.data.workspaceRooms = new Set();
      next();
    } catch {
      next(new Error('Authentication required.'));
    }
  });

  io.on('connection', (socket) => {
    const { userId } = socket.data.auth;
    const { deviceId, deviceName } = socket.data;
    const userChannel = userRoom(userId);
    const key = deviceConnectionKey(userId, deviceId);
    const existingConnections = activeDeviceConnections.get(key) ?? 0;
    activeDeviceConnections.set(key, existingConnections + 1);
    socket.join(userChannel);

    socket.data.deviceRegistration = (async () => {
      try {
        await Device.findOneAndUpdate(
          { userId, deviceId },
          {
            $set: {
              deviceName,
              lastSeen: new Date(),
              connectionStatus: 'connected',
            },
            $setOnInsert: { userId, deviceId },
          },
          { new: true, upsert: true, runValidators: true },
        );
      } catch (error) {
        if (error.code === 11000) {
          try {
            await Device.updateOne(
              { userId, deviceId },
              {
                $set: {
                  deviceName,
                  lastSeen: new Date(),
                  connectionStatus: 'connected',
                },
              },
            );
          } catch (registrationError) {
            logError('Could not update connected device.', registrationError);
            socket.disconnect(true);
            return false;
          }
        } else {
          logError('Could not register connected device.', error);
          socket.disconnect(true);
          return false;
        }
      }

      if (!socket.connected) {
        if (!activeDeviceConnections.has(key)) {
          try {
            await Device.updateOne(
              { userId, deviceId },
              { $set: { connectionStatus: 'disconnected', lastSeen: new Date() } },
            );
          } catch (error) {
            logError('Could not update disconnected device.', error);
          }
        }
        return false;
      }

      if (existingConnections === 0) {
        socket.to(userChannel).emit('device-connected', {
          deviceId,
          deviceName,
          lastSeen: new Date().toISOString(),
        });
      }
      return true;
    })();

    let sessionCheck;
    void socket.data.deviceRegistration.then((registered) => {
      if (!registered || !socket.connected) {
        return;
      }
      sessionCheck = setInterval(() => {
        void verifySocketSession(socket)
          .then(() => Device.updateOne(
            { userId, deviceId },
            { $set: { lastSeen: new Date(), connectionStatus: 'connected' } },
          ))
          .catch(() => socket.disconnect(true));
      }, 60_000);
      sessionCheck.unref?.();
    }).catch((error) => {
      logError('Could not initialize device session checks.', error);
      socket.disconnect(true);
    });

    socket.on('join-workspace', async (payload, callback) => {
      try {
        if (!await socket.data.deviceRegistration) {
          throw new Error('Device connection is no longer active.');
        }
        validateWorkspacePayload(payload);
        await authorizeWorkspace(socket, payload.workspaceId);
        await socket.join(workspaceRoom(payload.workspaceId));
        socket.data.workspaceRooms.add(payload.workspaceId);
        acknowledge(callback, { ok: true, workspaceId: payload.workspaceId });
      } catch (error) {
        acknowledge(callback, socketFailure(error));
      }
    });

    socket.on('leave-workspace', async (payload, callback) => {
      try {
        if (!await socket.data.deviceRegistration) {
          throw new Error('Device connection is no longer active.');
        }
        validateWorkspacePayload(payload);
        await verifySocketSession(socket);
        await socket.leave(workspaceRoom(payload.workspaceId));
        socket.data.workspaceRooms.delete(payload.workspaceId);
        acknowledge(callback, { ok: true, workspaceId: payload.workspaceId });
      } catch (error) {
        acknowledge(callback, socketFailure(error));
      }
    });

    socket.on('sync-request', (payload, callback) => {
      void sendSyncResponse(socket, payload, callback);
    });

    socket.on('disconnect', (reason) => {
      if (sessionCheck) {
        clearInterval(sessionCheck);
      }
      const connectionCount = (activeDeviceConnections.get(key) ?? 1) - 1;
      if (connectionCount > 0) {
        activeDeviceConnections.set(key, connectionCount);
        return;
      }
      activeDeviceConnections.delete(key);
      void Device.updateOne(
        { userId, deviceId },
        { $set: { connectionStatus: 'disconnected', lastSeen: new Date() } },
      ).then(() => {
        if (activeDeviceConnections.has(key)) {
          return Device.updateOne(
            { userId, deviceId },
            { $set: { connectionStatus: 'connected', lastSeen: new Date() } },
          );
        }
        io.to(userChannel).emit('device-disconnected', {
          deviceId,
          deviceName,
          lastSeen: new Date().toISOString(),
          reason: typeof reason === 'string' ? reason : 'disconnected',
        });
        return undefined;
      }).catch((error) => {
        logError('Could not update disconnected device.', error);
      });
    });
  });

  return io;
}

export { userRoom, workspaceRoom };
