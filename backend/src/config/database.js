import mongoose from 'mongoose';
import env from './env.js';

export async function connectDatabase() {
  await mongoose.connect(env.mongoUri);
  console.info('Connected to MongoDB.');
}

export function isDatabaseReady() {
  return mongoose.connection.readyState === 1;
}

