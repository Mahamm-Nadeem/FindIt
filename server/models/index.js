import mongoose from 'mongoose';
import bcrypt from 'bcrypt';
import { isValidUITLocation } from '../config/locations.js';

const { Schema, model } = mongoose;
const objectId = (ref, required = true) => ({ type: Schema.Types.ObjectId, ref, required });
const requiredText = (minlength, maxlength) => ({ type: String, required: true, trim: true, minlength, maxlength });

const userSchema = new Schema({
  name: requiredText(2, 80),
  email: { type: String, required: true, trim: true, lowercase: true, match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/ },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ['user', 'admin'], default: 'user' },
  status: { type: String, enum: ['active', 'suspended'], default: 'active' },
  tokenVersion: { type: Number, default: 0, select: false }
}, { timestamps: true });
userSchema.index({ email: 1 }, { unique: true });
userSchema.index({ role: 1 });
userSchema.virtual('password').set(function (value) { this._plainPassword = value; });
userSchema.pre('validate', async function () {
  if (this._plainPassword !== undefined) {
    if (typeof this._plainPassword !== 'string' || this._plainPassword.length < 8 || this._plainPassword.length > 128) {
      this.invalidate('password', 'Password must contain 8–128 characters');
    } else {
      this.passwordHash = await bcrypt.hash(this._plainPassword, 12);
    }
    this._plainPassword = undefined;
  }
});
userSchema.methods.verifyPassword = function (plain) { return bcrypt.compare(plain, this.passwordHash); };

const categorySchema = new Schema({
  name: requiredText(2, 50),
  slug: { ...requiredText(2, 60), lowercase: true, match: /^[a-z0-9]+(?:-[a-z0-9]+)*$/ },
  description: { type: String, trim: true, maxlength: 300 },
  isActive: { type: Boolean, default: true }
}, { timestamps: true });
categorySchema.index({ slug: 1 }, { unique: true });
categorySchema.index({ isActive: 1 });

const locationSchema = new Schema({
  campus: requiredText(2, 80), building: { type: String, trim: true, maxlength: 80 },
  area: requiredText(2, 100), description: { type: String, trim: true, maxlength: 200 }
}, { _id: false, validate: { validator: isValidUITLocation, message: 'Location must belong to configured UIT University locations' } });

const itemSchema = new Schema({
  title: requiredText(5, 120), description: requiredText(20, 2000),
  identifyingDetails: { type: String, trim: true, maxlength: 500, select: false },
  type: { type: String, required: true, enum: ['lost', 'found'] },
  categoryId: objectId('Category'), reportedBy: objectId('User'),
  location: { type: locationSchema, required: true },
  occurredAt: { type: Date, required: true, validate: { validator: d => d <= new Date(Date.now() + 300000), message: 'Date cannot be in the future' } },
  imageUrl: { type: String, trim: true, validate: { validator: v => !v || /^https:\/\//.test(v) || (v.length <= 750000 && /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(v)), message: 'Use an HTTPS image or a PNG/JPEG/WebP upload under 500 KB' } },
  color: { type: String, trim: true, maxlength: 40 },
  tags: { type: [String], default: [], validate: { validator: a => a.length <= 8 && new Set(a).size === a.length && a.every(t => t.length >= 2 && t.length <= 30), message: 'Invalid tags' } },
  status: { type: String, enum: ['active', 'claim_pending', 'handover_pending', 'recovered', 'closed', 'expired'], default: 'active' },
  expiresAt: { type: Date, required: true, validate: { validator: function (d) { return d > (this.createdAt || new Date()); }, message: 'Expiry must be in the future' } },
  recoveredAt: Date,
  handover: { confirmedAt: Date, confirmedBy: objectId('User', false), note: { type: String, trim: true, maxlength: 500 } }
}, { timestamps: true });
itemSchema.pre('validate', function () { this.tags = [...new Set((this.tags || []).map(t => t.trim().toLowerCase()))]; });
itemSchema.pre('deleteOne', { query: true, document: false }, async function () {
  const item = await this.model.findOne(this.getFilter()).select('status');
  if (item && (item.status !== 'active' || await mongoose.model('Claim').exists({ itemId: item._id }))) {
    throw new Error('Reports with claims or final outcomes cannot be deleted');
  }
});
itemSchema.index({ title: 'text', description: 'text', tags: 'text' });
itemSchema.index({ status: 1, type: 1, createdAt: -1 });
itemSchema.index({ reportedBy: 1, createdAt: -1 });
itemSchema.index({ categoryId: 1, status: 1, createdAt: -1 });
itemSchema.index({ expiresAt: 1, status: 1 });

const claimSchema = new Schema({
  itemId: objectId('Item'), claimantId: objectId('User'),
  ownershipDescription: requiredText(20, 1500), proofDescription: { ...requiredText(20, 1500), select: false },
  status: { type: String, enum: ['pending', 'approved', 'rejected', 'withdrawn'], default: 'pending' },
  reviewedBy: objectId('User', false), reviewDate: Date,
  reviewNote: { type: String, trim: true, maxlength: 1000 }
}, { timestamps: true });
claimSchema.index({ itemId: 1, status: 1 });
claimSchema.index({ claimantId: 1, createdAt: -1 });
claimSchema.index({ itemId: 1, claimantId: 1 }, { unique: true, partialFilterExpression: { status: 'pending' } });
claimSchema.index({ itemId: 1 }, { unique: true, partialFilterExpression: { status: 'approved' } });

const notificationSchema = new Schema({
  recipientId: objectId('User'),
  type: { type: String, required: true, enum: ['claim_submitted', 'claim_approved', 'claim_rejected', 'item_recovered'] },
  title: requiredText(2, 120), message: requiredText(2, 500),
  metadata: { itemId: objectId('Item', false), claimId: objectId('Claim', false) },
  isRead: { type: Boolean, default: false }, eventKey: String
}, { timestamps: true });
notificationSchema.index({ recipientId: 1, createdAt: -1 });
notificationSchema.index({ recipientId: 1, isRead: 1, createdAt: -1 });
notificationSchema.index({ eventKey: 1 }, { unique: true, partialFilterExpression: { eventKey: { $type: 'string' } } });

const activityLogSchema = new Schema({
  eventType: { type: String, required: true, enum: ['item_created', 'claim_submitted', 'claim_approved', 'claim_rejected', 'item_recovered', 'item_closed', 'item_deleted'] },
  actorId: objectId('User', false),
  subjectType: { type: String, required: true, enum: ['item', 'claim', 'user', 'category'] },
  subjectId: { type: Schema.Types.ObjectId, required: true },
  summary: requiredText(2, 300),
  metadata: { previousStatus: String, nextStatus: String, itemId: Schema.Types.ObjectId },
  eventKey: { type: String, trim: true }
}, { timestamps: { createdAt: true, updatedAt: false } });
activityLogSchema.index({ createdAt: -1 });
activityLogSchema.index({ subjectType: 1, subjectId: 1, createdAt: -1 });
activityLogSchema.index({ eventKey: 1 }, { unique: true, partialFilterExpression: { eventKey: { $type: 'string' } } });

export const User = model('User', userSchema);
export const Category = model('Category', categorySchema);
export const Item = model('Item', itemSchema);
export const Claim = model('Claim', claimSchema);
export const Notification = model('Notification', notificationSchema);
export const ActivityLog = model('ActivityLog', activityLogSchema);
