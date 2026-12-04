import { isDatabaseReady } from '../config/database.js';

export function getHealth(_request, response) {
  const databaseConnected = isDatabaseReady();
  const status = databaseConnected ? 'ok' : 'degraded';

  return response.status(databaseConnected ? 200 : 503).json({
    status,
    service: 'syncspace-api',
    database: databaseConnected ? 'connected' : 'disconnected',
    timestamp: new Date().toISOString(),
  });
}

