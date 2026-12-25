import 'dotenv/config';
import mongoose from 'mongoose';
import { app } from './app.js';
import { connectDatabase } from './config/db.js';
import { setupDatabase } from '../database/setup.js';
import { startStreams, stopStreams } from './triggers/streams.js';

try {
  await connectDatabase();
  await setupDatabase();
  if (process.env.ENABLE_CHANGE_STREAMS !== 'false') await startStreams();
  const server = app.listen(Number(process.env.PORT) || 4000, () => console.log('FindIt API listening'));
  const shutdown = async () => { server.close(); await stopStreams(); await mongoose.disconnect(); process.exit(0); };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
} catch (error) {
  console.error('Database connection failed:', error.message);
  process.exitCode = 1;
}
