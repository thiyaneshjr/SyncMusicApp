// Connects to MongoDB if MONGODB_URI is set. Without it the server still runs,
// keeping rooms only in memory, so you can develop before setting up Atlas.
import mongoose from 'mongoose';
import { config } from './config.js';

export let dbEnabled = false;

export async function connectDb() {
  if (!config.mongoUri) {
    console.warn('[db] MONGODB_URI not set: using in-memory rooms only (lost on restart).');
    return;
  }
  await mongoose.connect(config.mongoUri);
  dbEnabled = true;
  console.log('[db] Connected to MongoDB');
}
