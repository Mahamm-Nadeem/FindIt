import { Router } from 'express';
import mongoose from 'mongoose';
import { ActivityLog, Category, Claim, Item, Notification, User } from '../models/index.js';
import { authenticate, requireAdmin, publicUser, AppError } from '../services/auth.js';
import { createItem, listItems, getItem, updateItem, deleteItem, submitClaim, reviewClaim, withdrawClaim, confirmHandover, closeItem, recoverLostItem, getStatistics, getPublicStatistics, getPossibleDuplicates, refreshCategoryStatistics, expireReports, id, page } from '../services/core.js';
import { UIT_LOCATIONS } from '../config/locations.js';

export const api = Router();
const route = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
const body = req => req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
const paginate = req => ({ skip: (page(req.query.page) - 1) * 20, limit: 20 });

api.get('/categories', route(async (_req, res) => res.json(await Category.find({ isActive: true }).select('name slug description').sort('name').lean())));
api.get('/locations', (_req, res) => res.json(UIT_LOCATIONS));
api.get('/public/stats', route(async (_req, res) => res.json(await getPublicStatistics())));
api.get('/items', route(async (req, res) => res.json(await listItems(req.query))));
api.get('/items/active-view', route(async (_req, res) => res.json(await mongoose.connection.db.collection('activeItemsView').find().limit(12).toArray())));
api.get('/items/:id', route(async (req, res) => res.json(await getItem(req.params.id))));

api.use(authenticate);
api.get('/users/me', (req, res) => res.json({ user: publicUser(req.user) }));
api.get('/users/me/summary', route(async (req, res) => {
  const [reports, lost, found, recovered, pendingClaims, approvedClaims] = await Promise.all([
    Item.countDocuments({ reportedBy: req.user._id }), Item.countDocuments({ reportedBy: req.user._id, type: 'lost' }),
    Item.countDocuments({ reportedBy: req.user._id, type: 'found' }), Item.countDocuments({ reportedBy: req.user._id, status: 'recovered' }),
    Claim.countDocuments({ claimantId: req.user._id, status: 'pending' }), Claim.countDocuments({ claimantId: req.user._id, status: 'approved' })
  ]);
  res.json({ reports, lost, found, recovered, pendingClaims, approvedClaims });
}));
api.get('/users/me/activity', route(async (req, res) => res.json(await ActivityLog.find({ actorId: req.user._id }).sort({ createdAt: -1 }).limit(5).lean())));
api.patch('/users/me', route(async (req, res) => {
  if (body(req).name !== undefined) req.user.name = body(req).name;
  await req.user.save(); res.json({ user: publicUser(req.user) });
}));
api.post('/users/me/password', route(async (req, res) => {
  const { currentPassword, newPassword } = body(req);
  if (typeof currentPassword !== 'string' || typeof newPassword !== 'string' || newPassword.length < 12) throw new AppError(400, 'Current password and a new password of at least 12 characters are required');
  const user = await User.findById(req.user._id).select('+passwordHash +tokenVersion');
  if (!await user.verifyPassword(currentPassword)) throw new AppError(401, 'Current password is incorrect');
  user.password = newPassword; user.tokenVersion = (user.tokenVersion || 0) + 1;
  await user.save(); res.json({ message: 'Password changed. Please log in again.' });
}));
api.get('/users/me/items', route(async (req, res) => res.json(await Item.find({ reportedBy: req.user._id }).sort({ createdAt: -1 }).skip(paginate(req).skip).limit(20).lean())));
api.get('/users/me/claims', route(async (req, res) => res.json(await Claim.find({ claimantId: req.user._id }).select('-proofDescription').populate('itemId', 'title type status').sort({ createdAt: -1 }).skip(paginate(req).skip).limit(20).lean())));
api.post('/items', route(async (req, res) => res.status(201).json(await createItem(body(req), req.user))));
api.patch('/items/:id', route(async (req, res) => res.json(await updateItem(req.params.id, body(req), req.user))));
api.delete('/items/:id', route(async (req, res) => { await deleteItem(req.params.id, req.user); res.status(204).end(); }));
api.post('/items/:id/claims', route(async (req, res) => res.status(201).json(await submitClaim(req.params.id, body(req), req.user))));
api.post('/items/:id/handover', route(async (req, res) => res.json(await confirmHandover(req.params.id, req.user, body(req).note))));
api.post('/items/:id/close', route(async (req, res) => res.json(await closeItem(req.params.id, req.user))));
api.post('/items/:id/recover-lost', route(async (req, res) => res.json(await recoverLostItem(req.params.id, req.user))));
api.patch('/claims/:id/withdraw', route(async (req, res) => { await withdrawClaim(req.params.id, req.user); res.json({ status: 'withdrawn' }); }));
api.get('/notifications', route(async (req, res) => res.json(await Notification.find({ recipientId: req.user._id }).sort({ createdAt: -1 }).skip(paginate(req).skip).limit(20).lean())));
api.patch('/notifications/:id/read', route(async (req, res) => {
  const notification = await Notification.findOneAndUpdate({ _id: id(req.params.id), recipientId: req.user._id }, { $set: { isRead: true } }, { new: true });
  if (!notification) throw new AppError(404, 'Notification not found');
  res.json(notification);
}));
api.patch('/notifications/read-all', route(async (req, res) => res.json(await Notification.updateMany({ recipientId: req.user._id, isRead: false }, { $set: { isRead: true } }))));

api.use('/admin', requireAdmin);
api.get('/admin/users', route(async (req, res) => {
  const filter = {};
  if (req.query.role) { if (!['user', 'admin'].includes(req.query.role)) throw new AppError(400, 'Invalid role'); filter.role = req.query.role; }
  if (req.query.status) { if (!['active', 'suspended'].includes(req.query.status)) throw new AppError(400, 'Invalid status'); filter.status = req.query.status; }
  if (req.query.q) filter.$or = [{ name: new RegExp(String(req.query.q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').slice(0, 80), 'i') }, { email: new RegExp(String(req.query.q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').slice(0, 80), 'i') }];
  res.json(await User.find(filter).sort({ createdAt: -1 }).skip(paginate(req).skip).limit(20).lean());
}));
api.patch('/admin/users/:id/status', route(async (req, res) => {
  if (!['active', 'suspended'].includes(body(req).status)) throw new AppError(400, 'Invalid status');
  if (req.params.id === req.user.id) throw new AppError(409, 'Cannot suspend yourself');
  const user = await User.findByIdAndUpdate(id(req.params.id), { status: body(req).status }, { new: true, runValidators: true });
  if (!user) throw new AppError(404, 'User not found'); res.json(publicUser(user));
}));
api.get('/admin/items', route(async (req, res) => {
  const filter = {};
  if (req.query.type) { if (!['lost', 'found'].includes(req.query.type)) throw new AppError(400, 'Invalid type'); filter.type = req.query.type; }
  if (req.query.status) { if (!['active', 'claim_pending', 'handover_pending', 'recovered', 'closed', 'expired'].includes(req.query.status)) throw new AppError(400, 'Invalid status'); filter.status = req.query.status; }
  if (req.query.q) filter.$text = { $search: String(req.query.q).slice(0, 100) };
  res.json(await Item.find(filter).select('+identifyingDetails').sort({ createdAt: -1 }).skip(paginate(req).skip).limit(20).populate('reportedBy', 'name email').lean());
}));
api.get('/admin/duplicates', route(async (_req, res) => res.json(await getPossibleDuplicates())));
api.get('/admin/claims', route(async (req, res) => res.json(await Claim.find().select('+proofDescription').sort({ createdAt: -1 }).skip(paginate(req).skip).limit(20).populate('claimantId', 'name email').populate('itemId', 'title status').lean())));
api.get('/admin/handovers', route(async (req, res) => res.json(await Item.find({ status: 'recovered', 'handover.confirmedAt': { $exists: true } }).sort({ recoveredAt: -1 }).skip(paginate(req).skip).limit(20).populate('reportedBy', 'name').populate('handover.confirmedBy', 'name').lean())));
api.patch('/admin/claims/:id', route(async (req, res) => res.json(await reviewClaim(req.params.id, body(req).status, req.user, body(req).reviewNote))));
api.get('/admin/categories', route(async (_req, res) => res.json(await Category.find().sort('name').lean())));
api.post('/admin/categories', route(async (req, res) => res.status(201).json(await Category.create({ name: body(req).name, slug: body(req).slug, description: body(req).description }))));
api.patch('/admin/categories/:id', route(async (req, res) => {
  const allowed = Object.fromEntries(['name', 'slug', 'description', 'isActive'].filter(k => body(req)[k] !== undefined).map(k => [k, body(req)[k]]));
  const category = await Category.findByIdAndUpdate(id(req.params.id), allowed, { new: true, runValidators: true });
  if (!category) throw new AppError(404, 'Category not found'); res.json(category);
}));
api.delete('/admin/categories/:id', route(async (req, res) => {
  const categoryId = id(req.params.id);
  if (await Item.exists({ categoryId })) throw new AppError(409, 'Deactivate categories with reports');
  if (!await Category.findByIdAndDelete(categoryId)) throw new AppError(404, 'Category not found');
  res.status(204).end();
}));
api.get('/admin/analytics', route(async (_req, res) => res.json(await getStatistics())));
api.post('/admin/analytics/refresh', route(async (_req, res) => res.json(await refreshCategoryStatistics())));
api.get('/admin/analytics/materialized', route(async (_req, res) => res.json(await mongoose.connection.db.collection('categoryStatistics').find().toArray())));
api.get('/admin/activity', route(async (req, res) => res.json(await ActivityLog.find().sort({ createdAt: -1 }).skip(paginate(req).skip).limit(20).lean())));
api.post('/admin/maintenance/expire', route(async (req, res) => res.json(await expireReports(body(req).ordered === true))));
