import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDatabase } from '../server/config/db.js';
import { Category, Item, User, Claim } from '../server/models/index.js';
import { setupDatabase } from './setup.js';
import { UIT_LOCATIONS } from '../server/config/locations.js';

await connectDatabase();
try {
  await setupDatabase();
  const names = ['Electronics', 'Books', 'Keys', 'Accessories', 'Documents', 'Bags', 'Clothing', 'Sports'];
  const categories = [];
  for (const name of names) categories.push(await Category.findOneAndUpdate({ slug: name.toLowerCase() }, { $setOnInsert: { name, slug: name.toLowerCase() } }, { upsert: true, new: true }));
  const seedPassword = process.env.SEED_PASSWORD;
  if (!seedPassword || seedPassword.length < 8) throw new Error('Set SEED_PASSWORD (8+ characters) before seeding');
  const accounts = [
    { name: 'Ayesha Khan', email: 'ayesha@findit.test', role: 'user' },
    { name: 'Bilal Ahmed', email: 'bilal@findit.test', role: 'user' },
    { name: 'Hira Shah', email: 'hira@findit.test', role: 'user' }
  ];
  let existingAdmin = await User.findOne({ role: 'admin' });
  if (!existingAdmin) existingAdmin = await User.create({ name: 'FindIt Admin', email: process.env.SEED_ADMIN_EMAIL || 'admin@findit.test', role: 'admin', password: seedPassword });
  const users = [existingAdmin];
  for (const account of accounts) {
    let user = await User.findOne({ email: account.email });
    if (!user) user = await User.create({ ...account, password: seedPassword });
    users.push(user);
  }
  const campuses = [UIT_LOCATIONS.university];
  const areas = UIT_LOCATIONS.campuses[0].buildings[0].areas;
  const examples = ['Black wireless earbuds', 'Blue calculus notebook', 'Silver key ring', 'Brown leather wallet', 'Student ID card', 'Gray laptop bag', 'Green hoodie', 'Cricket bat'];
  const existing = await Item.countDocuments({ 'location.campus': { $in: campuses } });
  if (existing < 100) {
    const docs = Array.from({ length: 600 }, (_, i) => {
      const ageDays = i % 170;
      const occurredAt = new Date(Date.now() - ageDays * 86400000);
      return {
        title: examples[i % 8], description: `Reported near the ${areas[i % 5].toLowerCase()}. Distinctive details are available for ownership verification. Report reference ${i + 1}.`,
        type: i % 3 === 0 ? 'lost' : 'found', categoryId: categories[i % 8]._id,
        reportedBy: users[1 + i % 3]._id, location: { campus: campuses[0], area: areas[i % areas.length], building: UIT_LOCATIONS.campuses[0].buildings[0].name },
        occurredAt, expiresAt: new Date(Date.now() + (30 + i % 20) * 86400000),
        color: ['Black', 'Blue', 'Silver', 'Brown'][i % 4], tags: [names[i % 8].toLowerCase(), 'campus'], status: 'active',
        createdAt: occurredAt, updatedAt: occurredAt
      };
    });
    await Item.insertMany(docs);
  }
  const claimable = await Item.find({ type: 'found', status: 'active' }).limit(25);
  for (const [i, item] of claimable.entries()) {
    const claimant = users.find(u => String(u._id) !== String(item.reportedBy) && u.role === 'user');
    if (await Claim.exists({ itemId: item._id })) continue;
    const status = i < 8 ? 'pending' : i < 14 ? 'rejected' : i < 20 ? 'approved' : 'withdrawn';
    await Claim.create({ itemId: item._id, claimantId: claimant._id, ownershipDescription: 'I can identify the item through its distinctive details and where it was last used.', proofDescription: 'I have a purchase record and can describe a unique mark on the item.', status, ...(status === 'approved' || status === 'rejected' ? { reviewedBy: users[0]._id, reviewDate: new Date() } : {}) });
    if (status === 'pending') item.status = 'claim_pending';
    if (status === 'approved') {
      item.status = i < 17 ? 'handover_pending' : 'recovered';
      if (item.status === 'recovered') { item.recoveredAt = new Date(); item.handover = { confirmedAt: item.recoveredAt, confirmedBy: users[0]._id, note: 'Confirmed at campus security desk' }; }
    }
    await item.save();
  }
  const lost = await Item.find({ type: 'lost', status: 'active' }).limit(8);
  for (const report of lost) { report.status = 'recovered'; report.recoveredAt = new Date(); await report.save(); }
  console.log('Seed ready: categories, users, 600 reports, and varied claim outcomes.');
} finally { await mongoose.disconnect(); }
