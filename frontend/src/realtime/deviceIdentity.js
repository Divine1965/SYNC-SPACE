const STORAGE_KEY = 'syncspace-device-id';
const DEVICE_ID_PATTERN = /^[\w-]{8,128}$/;
let fallbackDeviceId;

function createDeviceId() {
  if (globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID();
  }
  if (globalThis.crypto?.getRandomValues) {
    const bytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(bytes);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  }
  return `device-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

function getDeviceName() {
  const platform = navigator.userAgentData?.platform || navigator.platform;
  return `${platform || 'Unknown platform'} browser`;
}

export function getDeviceIdentity() {
  let deviceId;
  try {
    deviceId = window.localStorage.getItem(STORAGE_KEY);
    if (!deviceId || !DEVICE_ID_PATTERN.test(deviceId)) {
      deviceId = createDeviceId();
      window.localStorage.setItem(STORAGE_KEY, deviceId);
    }
  } catch {
    fallbackDeviceId ??= createDeviceId();
    deviceId = fallbackDeviceId;
  }

  return {
    deviceId,
    deviceName: getDeviceName(),
  };
}
