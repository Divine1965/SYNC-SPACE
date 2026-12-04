import mongoose from 'mongoose';

const serverVersionSchema = new mongoose.Schema({
  revision: {
    type: Number,
    required: true,
    min: 0,
  },
  state: {
    type: mongoose.Schema.Types.Mixed,
    default: null,
  },
  deviceId: {
    type: String,
    default: null,
  },
  deviceName: {
    type: String,
    default: null,
  },
  capturedAt: {
    type: Date,
    required: true,
  },
}, { _id: false });

const workspaceConflictSchema = new mongoose.Schema({
  workspaceId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Workspace',
    required: true,
  },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  operationId: {
    type: String,
    default: null,
    maxlength: 128,
  },
  conflictKey: {
    type: String,
    required: true,
    maxlength: 128,
  },
  baseRevision: {
    type: Number,
    required: true,
    min: 0,
  },
  baseState: {
    type: mongoose.Schema.Types.Mixed,
    default: null,
  },
  serverRevision: {
    type: Number,
    required: true,
    min: 0,
  },
  serverState: {
    type: mongoose.Schema.Types.Mixed,
    default: null,
  },
  serverDeviceId: {
    type: String,
    default: null,
  },
  serverDeviceName: {
    type: String,
    default: null,
  },
  previousServerVersions: {
    type: [serverVersionSchema],
    default: [],
  },
  localState: {
    type: mongoose.Schema.Types.Mixed,
    required: true,
  },
  resolutionLocalState: {
    type: mongoose.Schema.Types.Mixed,
    default: null,
  },
  localDeviceId: {
    type: String,
    default: null,
  },
  localDeviceName: {
    type: String,
    default: null,
  },
  status: {
    type: String,
    enum: ['open', 'resolving', 'resolved'],
    required: true,
    default: 'open',
  },
  resolution: {
    type: String,
    enum: ['keep-server', 'keep-local', 'manual'],
    default: null,
  },
  resolvedAt: {
    type: Date,
    default: null,
  },
}, {
  timestamps: true,
});

workspaceConflictSchema.index({ workspaceId: 1, conflictKey: 1 }, { unique: true });
workspaceConflictSchema.index({ userId: 1, workspaceId: 1, status: 1, createdAt: -1 });

const WorkspaceConflict = mongoose.models.WorkspaceConflict
  || mongoose.model('WorkspaceConflict', workspaceConflictSchema);

export default WorkspaceConflict;
