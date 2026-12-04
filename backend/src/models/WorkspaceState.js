import mongoose from 'mongoose';

const workspaceStateSchema = new mongoose.Schema({
  workspaceId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Workspace',
    required: true,
    unique: true,
  },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  },
  revision: {
    type: Number,
    required: true,
    min: 1,
    validate: Number.isInteger,
  },
  state: {
    type: mongoose.Schema.Types.Mixed,
    required: true,
  },
  deviceId: {
    type: String,
    default: null,
    maxlength: 128,
  },
  deviceName: {
    type: String,
    default: null,
    maxlength: 100,
  },
  processedOperations: {
    type: [String],
    default: [],
  },
}, {
  timestamps: true,
});

const WorkspaceState = mongoose.models.WorkspaceState
  || mongoose.model('WorkspaceState', workspaceStateSchema);

export default WorkspaceState;
