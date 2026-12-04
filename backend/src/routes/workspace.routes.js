import { Router } from 'express';
import {
  createWorkspace,
  deleteWorkspace,
  getWorkspace,
  listWorkspaces,
  updateWorkspace,
} from '../controllers/workspace.controller.js';
import {
  getWorkspaceConflict,
  getWorkspaceHistory,
  getWorkspaceState,
  resolveWorkspaceConflict,
  saveWorkspaceState,
} from '../controllers/workspaceState.controller.js';
import authenticate from '../middleware/authenticate.js';

const workspaceRouter = Router();

workspaceRouter.use(authenticate);
workspaceRouter.route('/')
  .get(listWorkspaces)
  .post(createWorkspace);
workspaceRouter.route('/:workspaceId/state')
  .get(getWorkspaceState)
  .put(saveWorkspaceState);
workspaceRouter.get('/:workspaceId/history', getWorkspaceHistory);
workspaceRouter.get('/:workspaceId/conflicts/:conflictId', getWorkspaceConflict);
workspaceRouter.post('/:workspaceId/conflicts/:conflictId/resolve', resolveWorkspaceConflict);
workspaceRouter.route('/:workspaceId')
  .get(getWorkspace)
  .patch(updateWorkspace)
  .delete(deleteWorkspace);

export default workspaceRouter;

