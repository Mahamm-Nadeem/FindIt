import 'dotenv/config';
import mongoose from 'mongoose';
import { ActivityLog, Category, Claim, Item, Notification, User } from '../models/index.js';
import { handleEvent, startStreams, stopStreams } from '../triggers/streams.js';
import { confirmHandover, reviewClaim, submitClaim, refreshCategoryStatistics, expireReports, getStatistics, getPossibleDuplicates } from '../services/core.js';
import { setupDatabase } from '../../database/setup.js';

const uri = process.env.TEST_MONGODB_URI;
const suite = uri ? describe : describe.skip;
suite('database automation — real replica set', () => {
  let owner, claimant, admin, category, item, created = [];
  const makeItem = async () => {
    const doc = await Item.create({ title: 'Black wireless earbuds', description: 'Small case with a scratched corner, found near the library.', type: 'found', categoryId: category._id, reportedBy: owner._id, location: { campus: 'UIT University', building: 'VERIFIED_BUILDING_NAME', area: 'VERIFIED_AREA_NAME' }, occurredAt: new Date(Date.now() - 86400000), expiresAt: new Date(Date.now() + 86400000) });
    created.push(doc._id); return doc;
  };
  const event = (collection, operationType, doc, status) => ({ _id: { _data: `${collection}-${operationType}-${doc._id}-${Date.now()}` }, operationType, fullDocument: doc, documentKey: { _id: doc._id }, ...(status ? { updateDescription: { updatedFields: { status } } } : {}) });
  beforeAll(async () => {
    process.env.JWT_SECRET ||= 'test-secret-at-least-thirty-two-characters';
    await mongoose.connect(uri);
    await setupDatabase();
    const suffix = Date.now();
    [owner, claimant, admin] = await Promise.all(['Owner', 'Claimant', 'Admin'].map(async (name, i) => User.create({ name: `${name} Test`, email: `${name.toLowerCase()}-${suffix}@example.test`, password: 'TestPassword123', role: i === 2 ? 'admin' : 'user' })));
    category = await Category.create({ name: `Test Category ${suffix}`, slug: `test-category-${suffix}` });
    item = await makeItem();
  });
  afterAll(async () => {
    await stopStreams();
    await Notification.deleteMany({ recipientId: { $in: [owner?._id, claimant?._id] } });
    await ActivityLog.deleteMany({ subjectId: { $in: created } });
    await Claim.deleteMany({ itemId: { $in: created } });
    await Item.deleteMany({ _id: { $in: created } });
    if (category) await Category.deleteOne({ _id: category._id });
    await User.deleteMany({ _id: { $in: [owner?._id, claimant?._id, admin?._id] } });
    await mongoose.disconnect();
  });

  test('password pre-validation middleware hashes and verifies the secret', async () => {
    const saved = await User.findById(owner._id).select('+passwordHash');
    expect(saved.passwordHash).not.toBe('TestPassword123');
    expect(await saved.verifyPassword('TestPassword123')).toBe(true);
  });
  test('item pre-validation middleware normalizes and deduplicates tags', async () => {
    const target = await makeItem(); target.tags = [' Wallet ', 'wallet']; await target.save();
    expect((await Item.findById(target._id)).tags).toEqual(['wallet']);
  });
  test('item delete middleware blocks a report with claims', async () => {
    const target = await makeItem();
    await Claim.create({ itemId: target._id, claimantId: claimant._id, ownershipDescription: 'I recognize the distinctive scratches on this case.', proofDescription: 'I have the purchase receipt and serial number.' });
    await expect(Item.deleteOne({ _id: target._id })).rejects.toThrow('cannot be deleted');
    expect(await Item.exists({ _id: target._id })).toBeTruthy();
  });
  test('new item trigger writes one activity log even when replayed', async () => {
    const e = event('items', 'insert', item);
    await handleEvent('items', e); await handleEvent('items', e);
    expect(await ActivityLog.countDocuments({ eventKey: `items:${e._id._data}` })).toBe(1);
  });
  test('new claim trigger notifies report owner and records activity', async () => {
    const claim = await submitClaim(item._id, { ownershipDescription: 'I recognize the distinctive scratches on this case.', proofDescription: 'I have the purchase receipt and serial number.' }, claimant);
    const e = event('claims', 'insert', claim);
    await handleEvent('claims', e);
    expect(await Notification.findOne({ eventKey: `claims:${e._id._data}`, recipientId: owner._id })).toBeTruthy();
    expect(await ActivityLog.findOne({ eventKey: `claims:${e._id._data}` })).toBeTruthy();
  });
  test('unique partial index rejects a duplicate pending claim', async () => {
    const target = await makeItem();
    const input = { ownershipDescription: 'I recognize the distinctive scratches on this case.', proofDescription: 'I have the purchase receipt and serial number.' };
    await submitClaim(target._id, input, claimant);
    await expect(submitClaim(target._id, input, claimant)).rejects.toMatchObject({ code: 11000 });
    expect(await Claim.countDocuments({ itemId: target._id, status: 'pending' })).toBe(1);
  });
  test('approval keeps item awaiting handover and approval trigger notifies claimant', async () => {
    const claim = await Claim.findOne({ itemId: item._id, status: 'pending' });
    await reviewClaim(claim._id, 'approved', admin);
    expect((await Item.findById(item._id)).status).toBe('handover_pending');
    expect((await Claim.findById(claim._id)).status).toBe('approved');
    const e = event('claims', 'update', await Claim.findById(claim._id), 'approved');
    await handleEvent('claims', e);
    expect(await Notification.findOne({ eventKey: `claims:${e._id._data}`, recipientId: claimant._id })).toBeTruthy();
  });
  test('handover transaction and recovery trigger record completion', async () => {
    await confirmHandover(item._id, owner, 'Handed over at the security desk');
    const recovered = await Item.findById(item._id);
    expect(recovered.status).toBe('recovered');
    expect(recovered.handover.confirmedBy.toString()).toBe(owner.id);
    const e = event('items', 'update', recovered, 'recovered');
    await handleEvent('items', e);
    expect(await Notification.findOne({ eventKey: `items:${e._id._data}`, recipientId: claimant._id })).toBeTruthy();
  });
  test('failure after claim write rolls back both claim and item', async () => {
    const target = await makeItem();
    const claim = await submitClaim(target._id, { ownershipDescription: 'I recognize the distinctive scratches on this case.', proofDescription: 'I have the purchase receipt and serial number.' }, claimant);
    await expect(reviewClaim(claim._id, 'approved', admin, undefined, { afterClaimSaved: () => { throw new Error('Simulated failure'); } })).rejects.toThrow('Simulated failure');
    expect((await Claim.findById(claim._id)).status).toBe('pending');
    expect((await Item.findById(target._id)).status).toBe('claim_pending');
  });
  test('claim rejection trigger notifies claimant individually', async () => {
    const target = await makeItem();
    const claim = await submitClaim(target._id, { ownershipDescription: 'I recognize the distinctive scratches on this case.', proofDescription: 'I have the purchase receipt and serial number.' }, claimant);
    await reviewClaim(claim._id, 'rejected', admin);
    const e = event('claims', 'update', await Claim.findById(claim._id), 'rejected');
    await handleEvent('claims', e);
    expect(await Notification.findOne({ eventKey: `claims:${e._id._data}`, type: 'claim_rejected' })).toBeTruthy();
  });
  test('materialized statistics change after a source report is inserted', async () => {
    const before = await refreshCategoryStatistics();
    const old = before.find(row => String(row._id) === String(category._id)).totalReports;
    await makeItem();
    const after = await refreshCategoryStatistics();
    expect(after.find(row => String(row._id) === String(category._id)).totalReports).toBe(old + 1);
  });
  test('standard view excludes private fields and reads current source state', async () => {
    const target = await makeItem();
    const view = mongoose.connection.db.collection('activeItemsView');
    expect(await view.findOne({ _id: target._id })).toMatchObject({ title: target.title, status: 'active' });
    expect(await view.findOne({ _id: target._id })).not.toHaveProperty('reportedBy');
    target.status = 'closed'; await target.save();
    expect(await view.findOne({ _id: target._id })).toBeNull();
  });
  test('aggregation, lookup, match, group and unwind return source-derived data', async () => {
    const target = await makeItem(); target.tags = ['electronics', 'campus']; await target.save();
    const stats = await getStatistics();
    expect(stats.categories.some(row => row._id === category.name)).toBe(true);
    expect(stats.locations.some(row => row._id === 'UIT University')).toBe(true);
    expect(stats.tags.some(row => row._id === 'electronics')).toBe(true);
  });
  test('possible duplicates are grouped from actual reports', async () => {
    const first = await makeItem(); const second = await makeItem();
    const groups = await getPossibleDuplicates();
    expect(groups.some(group => group.reports.some(report => String(report.id) === String(first._id)) && group.reports.some(report => String(report.id) === String(second._id)))).toBe(true);
  });
  test('bulkWrite expires eligible reports in unordered and ordered modes', async () => {
    const first = await makeItem(); const second = await makeItem();
    await Item.updateMany({ _id: { $in: [first._id, second._id] } }, { $set: { expiresAt: new Date(Date.now() - 86400000) } });
    const result = await expireReports(false);
    expect(result.modifiedCount).toBeGreaterThanOrEqual(2);
    expect((await Item.findById(first._id)).status).toBe('expired');
    const third = await makeItem();
    await Item.updateOne({ _id: third._id }, { $set: { expiresAt: new Date(Date.now() - 86400000) } });
    expect((await expireReports(true)).modifiedCount).toBeGreaterThanOrEqual(1);
    expect((await Item.findById(third._id)).status).toBe('expired');
  });
  test('delete event writes an audit record and processing errors are surfaced', async () => {
    const target = await makeItem();
    await Item.deleteOne({ _id: target._id });
    const e = event('items', 'delete', target);
    await handleEvent('items', e);
    expect(await ActivityLog.findOne({ eventKey: `items:${e._id._data}` })).toBeTruthy();
    await expect(handleEvent('claims', { ...e, operationType: 'insert', fullDocument: null })).rejects.toThrow();
  });
  test('actual change stream receives a committed insert', async () => {
    await startStreams();
    const target = await makeItem();
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline && !await ActivityLog.exists({ subjectId: target._id, eventType: 'item_created' })) await new Promise(resolve => setTimeout(resolve, 100));
    expect(await ActivityLog.exists({ subjectId: target._id, eventType: 'item_created' })).toBeTruthy();
    await stopStreams();
  });
});
