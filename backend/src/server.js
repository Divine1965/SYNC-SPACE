import { createServer } from 'node:http';
import app from './app.js';
import { connectDatabase } from './config/database.js';
import env from './config/env.js';
import { attachSocketServer } from './realtime/socketServer.js';
import logError from './utils/logError.js';

async function startServer() {
  try {
    await connectDatabase();
    const server = createServer(app);
    const io = attachSocketServer(server);
    app.set('io', io);
    server.listen(env.port, () => {
      console.info(`SyncSpace API listening on port ${env.port}.`);
    });
  } catch (error) {
    logError('Unable to start SyncSpace API.', error);
    process.exitCode = 1;
  }
}

startServer();

