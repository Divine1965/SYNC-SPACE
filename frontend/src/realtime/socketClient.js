import { io } from 'socket.io-client';
import api from '../services/api.js';
import { getDeviceIdentity } from './deviceIdentity.js';

export default function createSocketClient(token) {
  const { deviceId, deviceName } = getDeviceIdentity();
  const socketUrl = new URL(api.defaults.baseURL, window.location.origin).origin;
  return io(socketUrl, {
    autoConnect: false,
    auth: { token, deviceId, deviceName },
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 500,
    reconnectionDelayMax: 10_000,
  });
}
