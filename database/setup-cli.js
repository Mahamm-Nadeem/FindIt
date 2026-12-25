import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDatabase } from '../server/config/db.js';
import { setupDatabase } from './setup.js';
await connectDatabase();
try { await setupDatabase(); console.log('Indexes and activeItemsView ready.'); } finally { await mongoose.disconnect(); }
