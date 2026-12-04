import mongoose from 'mongoose';

const deviceSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  deviceId: {
    type: String,
    required: true,
    maxlength: 128,
  },
  deviceName: {
    type: String,
    required: true,
    maxlength: 100,
  },
  lastSeen: {
    type: Date,
    required: true,
    default: Date.now,
  },
  connectionStatus: {
    type: String,
    enum: ['connected', 'disconnected'],
    required: true,
    default: 'disconnected',
  },
}, {
  timestamps: true,
});

deviceSchema.index({ userId: 1, deviceId: 1 }, { unique: true });

const Device = mongoose.models.Device || mongoose.model('Device', deviceSchema);

export default Device;
