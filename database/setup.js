import mongoose from 'mongoose';
import { Category, Claim, Item, User, Notification, ActivityLog } from '../server/models/index.js';

export async function setupDatabase() {
  await Promise.all([Category.init(), Claim.init(), Item.init(), User.init(), Notification.init(), ActivityLog.init()]);
  const db = mongoose.connection.db;
  const collections = await db.listCollections({ name: 'activeItemsView' }).toArray();
  if (!collections.length) await db.createCollection('activeItemsView', { viewOn: 'items', pipeline: [
    { $match: { status: { $in: ['active', 'claim_pending', 'handover_pending'] } } },
    { $project: { title: 1, description: 1, type: 1, categoryId: 1, location: { campus: '$location.campus', building: '$location.building', area: '$location.area' }, occurredAt: 1, imageUrl: 1, color: 1, tags: 1, status: 1, createdAt: 1 } }
  ] });
  return db.collection('activeItemsView').find().limit(1).toArray();
}
