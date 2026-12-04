import mongoose from 'mongoose';
import asyncHandler from '../middleware/asyncHandler.js';
import Workspace from '../models/Workspace.js';
import { findOwnedWorkspace } from '../services/workspaceAccess.js';
import AppError from '../utils/AppError.js';

const WORKSPACE_FIELDS = new Set(['name', 'description']);

function workspaceView(workspace) {
  return {
    id: workspace.id,
    name: workspace.name,
    description: workspace.description,
    createdAt: workspace.createdAt,
    updatedAt: workspace.updatedAt,
  };
}

function validateWorkspaceName(name) {
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 100) {
    throw new AppError(400, 'Workspace name must be between 1 and 100 characters.');
  }
  return name.trim();
}

function validateDescription(description) {
  if (typeof description !== 'string' || description.length > 500) {
    throw new AppError(400, 'Workspace description must be no more than 500 characters.');
  }
  return description.trim();
}

export const createWorkspace = asyncHandler(async (request, response) => {
  const body = request.body ?? {};
  const name = validateWorkspaceName(body.name);
  const description = body.description === undefined ? '' : validateDescription(body.description);
  const workspace = await Workspace.create({
    owner: new mongoose.Types.ObjectId(request.auth.userId),
    name,
    description,
  });

  return response.status(201).json({ workspace: workspaceView(workspace) });
});

export const listWorkspaces = asyncHandler(async (request, response) => {
  const workspaces = await Workspace.find({ owner: request.auth.userId })
    .sort({ updatedAt: -1 })
    .lean();

  return response.json({
    workspaces: workspaces.map((workspace) => ({
      id: workspace._id.toString(),
      name: workspace.name,
      description: workspace.description,
      createdAt: workspace.createdAt,
      updatedAt: workspace.updatedAt,
    })),
  });
});

export const getWorkspace = asyncHandler(async (request, response) => {
  const workspace = await findOwnedWorkspace(request.params.workspaceId, request.auth.userId);
  return response.json({ workspace: workspaceView(workspace) });
});

export const updateWorkspace = asyncHandler(async (request, response) => {
  const body = request.body ?? {};
  const fields = Object.keys(body);
  if (!fields.length || fields.some((field) => !WORKSPACE_FIELDS.has(field))) {
    throw new AppError(400, 'Provide a workspace name or description to update.');
  }

  const workspace = await findOwnedWorkspace(request.params.workspaceId, request.auth.userId);
  if (Object.hasOwn(body, 'name')) {
    workspace.name = validateWorkspaceName(body.name);
  }
  if (Object.hasOwn(body, 'description')) {
    workspace.description = validateDescription(body.description);
  }
  await workspace.save();

  return response.json({ workspace: workspaceView(workspace) });
});

export const deleteWorkspace = asyncHandler(async (request, response) => {
  const workspace = await findOwnedWorkspace(request.params.workspaceId, request.auth.userId);
  await workspace.deleteOne();
  return response.json({ message: 'Workspace deleted.' });
});

