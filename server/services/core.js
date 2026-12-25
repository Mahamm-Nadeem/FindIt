import mongoose from 'mongoose';
import { ActivityLog, Category, Claim, Item, Notification, User } from '../models/index.js';
import { AppError } from './auth.js';

const id = value => { if (!mongoose.isValidObjectId(value)) throw new AppError(400, 'Invalid identifier'); return value; };
const page = value => Math.min(100, Math.max(1, Number.parseInt(value, 10) || 1));
const object = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
const pick = (source, keys) => Object.fromEntries(keys.filter(k => source[k] !== undefined).map(k => [k, source[k]]));
const requireItem = async (itemId, session) => {
  const item = await Item.findById(id(itemId)).session(session || null);
  if (!item) throw new AppError(404, 'Item not found');
  return item;
};
const record = (eventType, actorId, subjectType, subjectId, summary, session, metadata = {}) =>
  ActivityLog.create([{ eventType, actorId, subjectType, subjectId, summary, metadata }], { session });

export async function createItem(input, user) {
  const data = pick(object(input), ['title', 'description', 'identifyingDetails', 'type', 'categoryId', 'location', 'occurredAt', 'imageUrl', 'color', 'tags', 'expiresAt']);
  const category = await Category.findById(id(data.categoryId));
  if (!category?.isActive) throw new AppError(400, 'Choose an active category');
  return Item.create({ ...data, reportedBy: user._id });
}

export async function listItems(query = {}) {
  const publicStatuses = ['active', 'claim_pending', 'handover_pending', 'recovered'];
  const filter = { status: query.status ? String(query.status) : { $in: publicStatuses } };
  if (query.status && !publicStatuses.includes(query.status)) throw new AppError(400, 'Invalid status');
  if (query.type) { if (!['lost', 'found'].includes(query.type)) throw new AppError(400, 'Invalid type'); filter.type = query.type; }
  if (query.categoryId) filter.categoryId = id(query.categoryId);
  if (query.campus || query.location) filter['location.campus'] = String(query.campus || query.location).slice(0, 80);
  if (query.building) filter['location.building'] = String(query.building).slice(0, 80);
  if (query.reportedFrom || query.reportedTo) {
    filter.createdAt = {};
    if (query.reportedFrom) { const d = new Date(query.reportedFrom); if (Number.isNaN(d.valueOf())) throw new AppError(400, 'Invalid start date'); filter.createdAt.$gte = d; }
    if (query.reportedTo) { const d = new Date(query.reportedTo); if (Number.isNaN(d.valueOf())) throw new AppError(400, 'Invalid end date'); d.setUTCHours(23, 59, 59, 999); filter.createdAt.$lte = d; }
  }
  if (query.q) filter.$text = { $search: String(query.q).slice(0, 100) };
  if (query.sort && !['newest', 'oldest'].includes(query.sort)) throw new AppError(400, 'Invalid sort');
  const p = page(query.page);
  const direction = query.sort === 'oldest' ? 1 : -1;
  const [items, total] = await Promise.all([
    Item.find(filter).select('title description type categoryId location occurredAt imageUrl color tags status reportedBy createdAt')
      .sort({ createdAt: direction, _id: direction }).skip((p - 1) * 12).limit(12).populate('categoryId', 'name slug').populate('reportedBy', 'name').lean(),
    Item.countDocuments(filter)
  ]);
  return { items, total, page: p, pages: Math.ceil(total / 12) };
}

export async function getItem(itemId) {
  const item = await Item.findOne({ _id: id(itemId), status: { $in: ['active', 'claim_pending', 'handover_pending', 'recovered'] } }).select('-handover.note').populate('categoryId', 'name slug').populate('reportedBy', 'name').lean();
  if (!item) throw new AppError(404, 'Item not found');
  return item;
}

export async function updateItem(itemId, input, user) {
  const item = await requireItem(itemId);
  if (String(item.reportedBy) !== user.id && user.role !== 'admin') throw new AppError(403, 'Forbidden');
  if (!['active', 'claim_pending'].includes(item.status)) throw new AppError(409, 'Report cannot be edited now');
  const data = pick(object(input), ['title', 'description', 'identifyingDetails', 'categoryId', 'location', 'occurredAt', 'imageUrl', 'color', 'tags', 'expiresAt']);
  if (data.categoryId) {
    const category = await Category.findById(id(data.categoryId));
    if (!category?.isActive) throw new AppError(400, 'Choose an active category');
  }
  Object.assign(item, data);
  return item.save();
}

export async function deleteItem(itemId, user) {
  const item = await requireItem(itemId);
  if (String(item.reportedBy) !== user.id && user.role !== 'admin') throw new AppError(403, 'Forbidden');
  if (item.status !== 'active' || await Claim.exists({ itemId: item._id })) throw new AppError(409, 'Reports with claims or final outcomes cannot be deleted');
  await Item.deleteOne({ _id: item._id, status: 'active' });
}

export async function submitClaim(itemId, input, user) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      const item = await requireItem(itemId, session);
      if (item.type !== 'found' || !['active', 'claim_pending'].includes(item.status)) throw new AppError(409, 'Item is not available for claims');
      if (String(item.reportedBy) === user.id) throw new AppError(403, 'Cannot claim your own report');
      const [claim] = await Claim.create([{ itemId: item._id, claimantId: user._id, ...pick(object(input), ['ownershipDescription', 'proofDescription']) }], { session });
      if (item.status === 'active') { item.status = 'claim_pending'; await item.save({ session }); }
      result = claim;
    });
    return result;
  } finally { await session.endSession(); }
}

export async function reviewClaim(claimId, decision, user, note, options = {}) {
  if (!['approved', 'rejected'].includes(decision)) throw new AppError(400, 'Invalid decision');
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      const claim = await Claim.findById(id(claimId)).session(session);
      if (!claim) throw new AppError(404, 'Claim not found');
      if (claim.status !== 'pending') throw new AppError(409, 'Claim already reviewed');
      const item = await requireItem(claim.itemId, session);
      if (item.status !== 'claim_pending') throw new AppError(409, 'Item is not awaiting review');
      claim.status = decision; claim.reviewedBy = user._id; claim.reviewDate = new Date(); claim.reviewNote = note;
      await claim.save({ session });
      if (options.afterClaimSaved) await options.afterClaimSaved();
      if (decision === 'approved') {
        await Claim.updateMany({ itemId: item._id, _id: { $ne: claim._id }, status: 'pending' }, { $set: { status: 'rejected', reviewedBy: user._id, reviewDate: new Date(), reviewNote: 'Another claim was approved' } }, { session });
        item.status = 'handover_pending';
      } else if (!await Claim.exists({ itemId: item._id, status: 'pending' }).session(session)) item.status = 'active';
      await item.save({ session });
      await record(`claim_${decision}`, user._id, 'claim', claim._id, `Claim ${decision}`, session, { itemId: item._id });
      result = claim;
    });
    return result;
  } finally { await session.endSession(); }
}

export async function withdrawClaim(claimId, user) {
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const claim = await Claim.findById(id(claimId)).session(session);
      if (!claim) throw new AppError(404, 'Claim not found');
      if (String(claim.claimantId) !== user.id) throw new AppError(403, 'Forbidden');
      if (claim.status !== 'pending') throw new AppError(409, 'Claim cannot be withdrawn');
      claim.status = 'withdrawn'; await claim.save({ session });
      const item = await requireItem(claim.itemId, session);
      if (!await Claim.exists({ itemId: item._id, status: 'pending' }).session(session)) { item.status = 'active'; await item.save({ session }); }
    });
  } finally { await session.endSession(); }
}

export async function confirmHandover(itemId, user, note) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      const item = await requireItem(itemId, session);
      if (item.status !== 'handover_pending') throw new AppError(409, 'Item is not awaiting handover');
      if (String(item.reportedBy) !== user.id && user.role !== 'admin') throw new AppError(403, 'Forbidden');
      const claim = await Claim.findOne({ itemId: item._id, status: 'approved' }).session(session);
      if (!claim) throw new AppError(409, 'Approved claim required');
      item.status = 'recovered'; item.recoveredAt = new Date();
      item.handover = { confirmedAt: item.recoveredAt, confirmedBy: user._id, note };
      await item.save({ session });
      await record('item_recovered', user._id, 'item', item._id, 'Handover confirmed', session, { itemId: item._id, previousStatus: 'handover_pending', nextStatus: 'recovered' });
      result = item;
    });
    return result;
  } finally { await session.endSession(); }
}

export async function closeItem(itemId, user) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      const item = await requireItem(itemId, session);
      if (String(item.reportedBy) !== user.id && user.role !== 'admin') throw new AppError(403, 'Forbidden');
      if (!['active', 'claim_pending'].includes(item.status)) throw new AppError(409, 'Report cannot be closed');
      await Claim.updateMany({ itemId: item._id, status: 'pending' }, { $set: { status: 'rejected', reviewedBy: user._id, reviewDate: new Date(), reviewNote: 'Report closed' } }, { session });
      const previousStatus = item.status; item.status = 'closed'; await item.save({ session });
      await record('item_closed', user._id, 'item', item._id, 'Report closed', session, { previousStatus, nextStatus: 'closed' });
      result = item;
    });
    return result;
  } finally { await session.endSession(); }
}

export async function recoverLostItem(itemId, user) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      const item = await requireItem(itemId, session);
      if (String(item.reportedBy) !== user.id && user.role !== 'admin') throw new AppError(403, 'Forbidden');
      if (item.type !== 'lost' || item.status !== 'active') throw new AppError(409, 'Lost report is not active');
      item.status = 'recovered'; item.recoveredAt = new Date(); await item.save({ session });
      await record('item_recovered', user._id, 'item', item._id, 'Lost item recovered', session, { previousStatus: 'active', nextStatus: 'recovered' });
      result = item;
    });
    return result;
  } finally { await session.endSession(); }
}

export async function getStatistics() {
  const [users, userStatuses, items, claims, categories, locations, monthly, tags] = await Promise.all([
    User.countDocuments(),
    User.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    Item.aggregate([{ $group: { _id: { type: '$type', status: '$status' }, count: { $sum: 1 } } }]),
    Claim.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    Item.aggregate([{ $lookup: { from: 'categories', localField: 'categoryId', foreignField: '_id', as: 'category' } }, { $unwind: '$category' }, { $group: { _id: '$category.name', count: { $sum: 1 } } }, { $sort: { count: -1 } }]),
    Item.aggregate([{ $match: { status: { $ne: 'closed' } } }, { $group: { _id: '$location.campus', count: { $sum: 1 } } }, { $sort: { count: -1 } }]),
    Item.aggregate([{ $group: { _id: { $dateToString: { format: '%Y-%m', date: '$createdAt' } }, lost: { $sum: { $cond: [{ $eq: ['$type', 'lost'] }, 1, 0] } }, found: { $sum: { $cond: [{ $eq: ['$type', 'found'] }, 1, 0] } } } }, { $sort: { _id: 1 } }]),
    Item.aggregate([{ $unwind: { path: '$tags', preserveNullAndEmptyArrays: false } }, { $group: { _id: '$tags', count: { $sum: 1 } } }, { $sort: { count: -1 } }, { $limit: 10 }])
  ]);
  return { users, userStatuses, items, claims, categories, locations, monthly, tags };
}

export async function getPublicStatistics() {
  const [counts] = await Item.aggregate([{ $group: {
    _id: null, totalReports: { $sum: 1 },
    lostReports: { $sum: { $cond: [{ $eq: ['$type', 'lost'] }, 1, 0] } },
    foundReports: { $sum: { $cond: [{ $eq: ['$type', 'found'] }, 1, 0] } },
    recoveredItems: { $sum: { $cond: [{ $eq: ['$status', 'recovered'] }, 1, 0] } }
  } }]);
  return counts || { totalReports: 0, lostReports: 0, foundReports: 0, recoveredItems: 0 };
}

export async function getPossibleDuplicates() {
  return Item.aggregate([
    { $match: { status: { $in: ['active', 'claim_pending', 'handover_pending'] } } },
    { $group: { _id: { title: { $toLower: '$title' }, categoryId: '$categoryId', campus: '$location.campus' }, count: { $sum: 1 }, reports: { $push: { id: '$_id', title: '$title', type: '$type', reportedBy: '$reportedBy', createdAt: '$createdAt' } } } },
    { $match: { count: { $gt: 1 } } },
    { $sort: { count: -1 } }, { $limit: 30 }
  ]);
}

export async function refreshCategoryStatistics() {
  await Category.aggregate([{ $lookup: { from: 'items', localField: '_id', foreignField: 'categoryId', as: 'items' } }, { $project: { name: 1, totalLost: { $size: { $filter: { input: '$items', as: 'i', cond: { $eq: ['$$i.type', 'lost'] } } } }, totalFound: { $size: { $filter: { input: '$items', as: 'i', cond: { $eq: ['$$i.type', 'found'] } } } }, totalReports: { $size: '$items' }, refreshedAt: '$$NOW' } }, { $merge: { into: 'categoryStatistics', on: '_id', whenMatched: 'replace', whenNotMatched: 'insert' } }]);
  return mongoose.connection.db.collection('categoryStatistics').find().toArray();
}

export async function expireReports(ordered = false) {
  const candidates = await Item.find({ status: 'active', expiresAt: { $lt: new Date() } }).select('_id').lean();
  if (!candidates.length) return { matchedCount: 0, modifiedCount: 0 };
  return Item.bulkWrite(candidates.map(i => ({ updateOne: { filter: { _id: i._id, status: 'active', expiresAt: { $lt: new Date() } }, update: { $set: { status: 'expired' } } } })), { ordered });
}

export { id, page };
