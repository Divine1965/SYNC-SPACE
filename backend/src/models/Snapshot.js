import mongoose from 'mongoose';

const snapshotSchema = new mongoose.Schema({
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
  savedAt: {
    type: Date,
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
});

snapshotSchema.index({ workspaceId: 1, revision: -1 }, { unique: true });

const Snapshot = mongoose.models.Snapshot || mongoose.model('Snapshot', snapshotSchema);

export default Snapshot;
