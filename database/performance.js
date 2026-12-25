import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDatabase } from '../server/config/db.js';

await connectDatabase();
try {
  const filter = { status: 'active', type: 'found' };
  const db = mongoose.connection.db;
  const coll = db.collection('performanceItems');
  await coll.drop().catch(error => { if (error.codeName !== 'NamespaceNotFound') throw error; });
  const source = await db.collection('items').find({}, { projection: { status: 1, type: 1, createdAt: 1 } }).toArray();
  if (source.length) await coll.insertMany(source);
  const count = await coll.countDocuments();
  const baseline = await coll.find(filter).limit(12).explain('executionStats');
  await coll.createIndex({ status: 1, type: 1, createdAt: -1 });
  const indexed = await coll.find(filter).hint({ status: 1, type: 1, createdAt: -1 }).limit(12).explain('executionStats');
  const summarize = e => ({ winningPlan: e.queryPlanner.winningPlan, executionTimeMillis: e.executionStats.executionTimeMillis, totalDocsExamined: e.executionStats.totalDocsExamined, totalKeysExamined: e.executionStats.totalKeysExamined, nReturned: e.executionStats.nReturned });
  console.log(JSON.stringify({ count, baseline: summarize(baseline), indexed: summarize(indexed) }, null, 2));
  await coll.drop();
} finally { await mongoose.disconnect(); }
