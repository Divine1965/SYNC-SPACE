import axios from 'axios';
import useAppStore from '../store/useAppStore.js';
import { countPendingChanges } from '../offline/database.js';
import { getDeviceIdentity } from '../realtime/deviceIdentity.js';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || 'http://localhost:5001/api',
  timeout: 10000,
  headers: {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use((config) => {
  const token = useAppStore.getState().token;
  const { deviceId, deviceName } = getDeviceIdentity();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  config.headers['X-SyncSpace-Device-Id'] = deviceId;
  config.headers['X-SyncSpace-Device-Name'] = deviceName;
  return config;
});

api.interceptors.response.use(undefined, (error) => {
  const appStore = useAppStore.getState();
  if (error.response?.status === 401 && appStore.token) {
    const userId = appStore.user?.id;
    appStore.clearSession();
    if (userId) {
      void countPendingChanges(userId)
        .then((pendingCount) => {
          if (pendingCount) {
            useAppStore.getState().setNotification({
              type: 'error',
              message: 'Your session expired. Offline changes are preserved on this device; sign in as the same account to sync them.',
            });
          }
        })
        .catch((storageError) => {
          console.error('Could not inspect pending offline changes after session expiration.', storageError);
        });
    }
  }
  return Promise.reject(error);
});

export default api;

