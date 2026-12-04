import mongoose from 'mongoose';

const workspaceSchema = new mongoose.Schema({
  owner: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  name: {
    type: String,
    required: true,
    trim: true,
    minlength: 1,
    maxlength: 100,
  },
  description: {
    type: String,
    default: '',
    maxlength: 500,
    trim: true,
  },
}, {
  timestamps: true,
  toJSON: {
    transform(_document, value) {
      delete value.owner;
      delete value.__v;
      return value;
    },
  },
});

workspaceSchema.index({ owner: 1, updatedAt: -1 });

const Workspace = mongoose.models.Workspace
  || mongoose.model('Workspace', workspaceSchema);

export default Workspace;

