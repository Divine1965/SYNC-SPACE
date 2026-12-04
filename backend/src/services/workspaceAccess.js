import AppError from '../utils/AppError.js';
import Workspace from '../models/Workspace.js';

const WORKSPACE_ID_PATTERN = /^[\da-f]{24}$/i;

export function assertWorkspaceId(id) {
  if (!WORKSPACE_ID_PATTERN.test(id)) {
    throw new AppError(400, 'Workspace ID is invalid.');
  }
}

export async function findOwnedWorkspace(id, userId) {
  assertWorkspaceId(id);
  const workspace = await Workspace.findOne({ _id: id, owner: userId });
  if (!workspace) {
    throw new AppError(404, 'Workspace not found.');
  }
  return workspace;
}
