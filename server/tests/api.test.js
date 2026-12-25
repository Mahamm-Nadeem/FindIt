import 'dotenv/config';
import mongoose from 'mongoose';
import request from 'supertest';
import { app } from '../app.js';
import { ActivityLog, Category, Claim, Item, Notification, User } from '../models/index.js';
import { setupDatabase } from '../../database/setup.js';

const uri = process.env.TEST_MONGODB_URI;
const suite = uri ? describe : describe.skip;

suite('integrated REST workflow on a replica set', () => {
  let owner, claimant, admin, category, itemId, claimId, ownerToken, claimantToken, adminToken;
  beforeAll(async () => {
    process.env.JWT_SECRET ||= 'test-secret-at-least-thirty-two-characters';
    await mongoose.connect(uri); await setupDatabase();
    const suffix = Date.now();
    category = await Category.create({ name: `Electronics ${suffix}`, slug: `electronics-${suffix}` });
    const create = async name => {
      const response = await request(app).post('/api/auth/register').send({ name: `${name} Tester`, email: `${name}-${suffix}@example.test`, password: 'StrongPassword123' });
      expect(response.status).toBe(201);
      return response.body;
    };
    const a = await create('owner'); const b = await create('claimant');
    owner = a.user; claimant = b.user; ownerToken = a.token; claimantToken = b.token;
    admin = await User.create({ name: 'Admin Tester', email: `admin-${suffix}@example.test`, password: 'StrongPassword123', role: 'admin' });
    adminToken = (await request(app).post('/api/auth/login').send({ email: admin.email, password: 'StrongPassword123' })).body.token;
  });
  afterAll(async () => {
    if (itemId) {
      await Notification.deleteMany({ 'metadata.itemId': itemId });
      await ActivityLog.deleteMany({ $or: [{ subjectId: itemId }, { 'metadata.itemId': itemId }] });
      await Claim.deleteMany({ itemId }); await Item.deleteMany({ _id: itemId });
    }
    if (category) await Category.deleteOne({ _id: category._id });
    await User.deleteMany({ _id: { $in: [owner?.id, claimant?.id, admin?._id].filter(Boolean) } });
    await mongoose.disconnect();
  });
  test('auth, validation, ownership, claim approval and separate handover', async () => {
    const post = (url, token, data = {}) => request(app).post(url).set('Authorization', `Bearer ${token}`).send(data);
    const report = { title: 'Black wireless earbuds', description: 'A case with a small scratch found beside the campus library.', type: 'found', categoryId: String(category._id), location: { campus: 'UIT University', building: 'VERIFIED_BUILDING_NAME', area: 'VERIFIED_AREA_NAME' }, occurredAt: new Date(Date.now() - 86400000).toISOString(), expiresAt: new Date(Date.now() + 86400000).toISOString() };
    expect((await post('/api/items', claimantToken, { ...report, categoryId: 'invalid' })).status).toBe(400);
    const created = await post('/api/items', ownerToken, report);
    expect(created.status).toBe(201); itemId = created.body._id;
    const filtered = await request(app).get('/api/items').query({ type: 'found', categoryId: String(category._id), campus: 'FAST Karachi', building: '', status: 'active', sort: 'oldest' });
    expect(filtered.status).toBe(200);
    expect(filtered.body.items.some(i => i._id === itemId)).toBe(true);
    expect((await request(app).get('/api/public/stats')).body.totalReports).toBeGreaterThan(0);
    const imageUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL/nwAAAABJRU5ErkJggg==';
    expect((await request(app).patch(`/api/items/${itemId}`).set('Authorization', `Bearer ${ownerToken}`).send({ imageUrl, identifyingDetails: 'Small private mark on the case' })).status).toBe(200);
    const publicItem = (await request(app).get(`/api/items/${itemId}`)).body;
    expect(publicItem.imageUrl).toBe(imageUrl);
    expect(publicItem).not.toHaveProperty('identifyingDetails');
    expect((await request(app).get('/api/users/me/summary').set('Authorization', `Bearer ${ownerToken}`)).body.reports).toBe(1);
    expect((await request(app).get(`/api/items/${itemId}`)).body.reportedBy.name).toBe(owner.name);
    expect((await request(app).patch(`/api/items/${itemId}`).set('Authorization', `Bearer ${claimantToken}`).send({ title: 'Changed title' })).status).toBe(403);
    expect((await request(app).get('/api/admin/claims').set('Authorization', `Bearer ${ownerToken}`)).status).toBe(403);
    const claimed = await post(`/api/items/${itemId}/claims`, claimantToken, { ownershipDescription: 'I recognize the scratched left corner of the case.', proofDescription: 'I have the purchase receipt and can identify its serial number.' });
    expect(claimed.status).toBe(201); claimId = claimed.body._id;
    expect((await Item.findById(itemId)).status).toBe('claim_pending');
    expect((await post(`/api/items/${itemId}/handover`, ownerToken)).status).toBe(409);
    const approved = await request(app).patch(`/api/admin/claims/${claimId}`).set('Authorization', `Bearer ${adminToken}`).send({ status: 'approved' });
    expect(approved.status).toBe(200);
    expect((await Item.findById(itemId)).status).toBe('handover_pending');
    expect((await Claim.findById(claimId)).status).toBe('approved');
    expect((await post(`/api/items/${itemId}/handover`, claimantToken)).status).toBe(403);
    expect((await post(`/api/items/${itemId}/handover`, ownerToken, { note: 'Handed over at security' })).status).toBe(200);
    const recovered = await Item.findById(itemId);
    expect(recovered.status).toBe('recovered'); expect(recovered.handover.note).toBe('Handed over at security');
  });
  test('password change invalidates the earlier JWT and old password', async () => {
    const changed = await request(app).post('/api/users/me/password').set('Authorization', `Bearer ${ownerToken}`).send({ currentPassword: 'StrongPassword123', newPassword: 'AnotherStrongPassword123' });
    expect(changed.status).toBe(200);
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${ownerToken}`)).status).toBe(401);
    expect((await request(app).post('/api/auth/login').send({ email: owner.email, password: 'StrongPassword123' })).status).toBe(401);
    expect((await request(app).post('/api/auth/login').send({ email: owner.email, password: 'AnotherStrongPassword123' })).status).toBe(200);
  });
});
