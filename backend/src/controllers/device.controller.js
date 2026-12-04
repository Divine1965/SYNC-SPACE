import asyncHandler from '../middleware/asyncHandler.js';
import Device from '../models/Device.js';

export const listDevices = asyncHandler(async (request, response) => {
  const devices = await Device.find({ userId: request.auth.userId })
    .sort({ lastSeen: -1 })
    .lean();

  return response.json({
    devices: devices.map((device) => ({
      deviceId: device.deviceId,
      deviceName: device.deviceName,
      lastSeen: device.lastSeen,
      connectionStatus: device.connectionStatus,
    })),
  });
});
