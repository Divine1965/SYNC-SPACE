import { Router } from 'express';
import { listDevices } from '../controllers/device.controller.js';
import authenticate from '../middleware/authenticate.js';

const deviceRouter = Router();

deviceRouter.use(authenticate);
deviceRouter.get('/', listDevices);

export default deviceRouter;
