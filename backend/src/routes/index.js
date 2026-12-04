import { Router } from 'express';
import authRouter from './auth.routes.js';
import deviceRouter from './device.routes.js';
import healthRouter from './health.routes.js';
import workspaceRouter from './workspace.routes.js';

const apiRouter = Router();

apiRouter.use('/health', healthRouter);
apiRouter.use('/auth', authRouter);
apiRouter.use('/devices', deviceRouter);
apiRouter.use('/workspaces', workspaceRouter);

export default apiRouter;

