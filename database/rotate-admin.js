import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDatabase } from '../server/config/db.js';
import { User } from '../server/models/index.js';

const currentEmail = process.env.CURRENT_ADMIN_EMAIL?.trim().toLowerCase();
const newEmail = process.env.NEW_ADMIN_EMAIL?.trim().toLowerCase();
const newPassword = process.env.NEW_ADMIN_PASSWORD;
if (!currentEmail || !newEmail || !newPassword || newPassword.length < 12) {
  console.error('Set CURRENT_ADMIN_EMAIL, NEW_ADMIN_EMAIL, and NEW_ADMIN_PASSWORD (12+ characters).');
  process.exit(1);
}

await connectDatabase();
try {
  const admin = await User.findOne({ email: currentEmail, role: 'admin' });
  if (!admin) throw new Error('Current admin account was not found');
  const conflict = await User.exists({ email: newEmail, _id: { $ne: admin._id } });
  if (conflict) throw new Error('New email is already in use');
  admin.email = newEmail;
  admin.password = newPassword;
  await admin.save();
  console.log(`Admin login changed to ${admin.email}. Existing JWTs remain valid until expiry; restart the API with a new JWT_SECRET to invalidate them.`);
} finally { await mongoose.disconnect(); }
