import mongoose from 'mongoose';
import { ActivityLog, Claim, Item, Notification, User } from '../models/index.js';

let streams = [];
let stopping = false;
const tokenCollection = () => mongoose.connection.db.collection('streamCheckpoints');
const keyOf = event => event._id?._data || JSON.stringify(event._id);
const safeCreate = async (Model, document) => {
  try { await Model.create(document); } catch (error) { if (error.code !== 11000) throw error; }
};

export async function handleEvent(collection, event) {
  const key = `${collection}:${keyOf(event)}`;
  const doc = event.fullDocument;
  if (collection === 'items' && event.operationType === 'insert') {
    await safeCreate(ActivityLog, { eventKey: key, eventType: 'item_created', actorId: doc.reportedBy, subjectType: 'item', subjectId: doc._id, summary: 'Item reported' });
  }
  if (collection === 'items' && event.operationType === 'delete') {
    await safeCreate(ActivityLog, { eventKey: key, eventType: 'item_deleted', subjectType: 'item', subjectId: event.documentKey._id, summary: 'Item deleted' });
  }
  if (collection === 'claims' && event.operationType === 'insert') {
    const item = await Item.findById(doc.itemId);
    if (item) await safeCreate(Notification, { eventKey: key, recipientId: item.reportedBy, type: 'claim_submitted', title: 'New ownership claim', message: 'A claim needs review.', metadata: { itemId: item._id, claimId: doc._id } });
    await safeCreate(ActivityLog, { eventKey: key, eventType: 'claim_submitted', actorId: doc.claimantId, subjectType: 'claim', subjectId: doc._id, summary: 'Ownership claim submitted', metadata: { itemId: doc.itemId } });
  }
  if (collection === 'claims' && event.operationType === 'update' && event.updateDescription?.updatedFields?.status === 'approved') {
    await safeCreate(Notification, { eventKey: key, recipientId: doc.claimantId, type: 'claim_approved', title: 'Claim approved', message: 'Your claim was approved. Physical handover is still pending.', metadata: { itemId: doc.itemId, claimId: doc._id } });
  }
  if (collection === 'claims' && event.operationType === 'update' && event.updateDescription?.updatedFields?.status === 'rejected') {
    await safeCreate(Notification, { eventKey: key, recipientId: doc.claimantId, type: 'claim_rejected', title: 'Claim rejected', message: 'Your ownership claim was not approved.', metadata: { itemId: doc.itemId, claimId: doc._id } });
  }
  if (collection === 'items' && event.operationType === 'update' && event.updateDescription?.updatedFields?.status === 'recovered') {
    const claim = await Claim.findOne({ itemId: doc._id, status: 'approved' });
    if (claim) await safeCreate(Notification, { eventKey: key, recipientId: claim.claimantId, type: 'item_recovered', title: 'Handover confirmed', message: 'The physical handover has been confirmed.', metadata: { itemId: doc._id, claimId: claim._id } });
  }
}

async function watchCollection(collection) {
  if (stopping) return;
  try {
    const checkpoint = await tokenCollection().findOne({ _id: collection });
    const stream = mongoose.connection.db.collection(collection).watch([], { fullDocument: 'updateLookup', ...(checkpoint?.token ? { resumeAfter: checkpoint.token } : {}) });
    stream.on('change', async event => {
      try {
        await handleEvent(collection, event);
        await tokenCollection().updateOne({ _id: collection }, { $set: { token: event._id, updatedAt: new Date() } }, { upsert: true });
      } catch (error) { console.error(`Change Stream ${collection}:`, error); }
    });
    stream.on('error', async error => {
      console.error(`Change Stream ${collection} stopped:`, error);
      streams = streams.filter(active => active !== stream);
      if (error.code === 286) {
        console.error(`Resume token expired for ${collection}; restarting at the current stream position`);
        await tokenCollection().deleteOne({ _id: collection }).catch(console.error);
      }
      if (!stopping) setTimeout(() => watchCollection(collection).catch(console.error), 2000);
    });
    streams.push(stream);
  } catch (error) {
    console.error(`Change Stream ${collection} could not start:`, error);
    if (!stopping) setTimeout(() => watchCollection(collection).catch(console.error), 2000);
  }
}

export async function startStreams() {
  stopping = false;
  await Promise.all(['items', 'claims'].map(watchCollection));
}

export async function stopStreams() { stopping = true; await Promise.all(streams.map(stream => stream.close())); streams = []; }
