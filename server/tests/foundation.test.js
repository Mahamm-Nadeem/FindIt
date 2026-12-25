import 'dotenv/config';
import mongoose from 'mongoose';
import request from 'supertest';
import { app } from '../app.js';
import { User } from '../models/index.js';

const uri = process.env.TEST_MONGODB_URI;
const describeWithMongo = uri ? describe : describe.skip;

describe('HTTP foundation', () => {
  test('health reports database state without exposing credentials', async () => {
    const response = await request(app).get('/api/health');
    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty('database');
    expect(response.text).not.toContain('mongodb+srv');
  });
  test('malformed JSON is rejected', async () => {
    const response = await request(app).post('/api/auth/register').set('Content-Type', 'application/json').send('{');
    expect(response.status).toBe(400);
  });
  test('protected route requires authentication', async () => {
    expect((await request(app).get('/api/auth/me')).status).toBe(401);
  });
});

describeWithMongo('real MongoDB foundation', () => {
  let created = [];
  beforeAll(async () => { process.env.JWT_SECRET ||= 'test-secret-at-least-thirty-two-characters'; await mongoose.connect(uri); await User.init(); });
  afterAll(async () => {
    if (created.length) await User.deleteMany({ _id: { $in: created } });
    await mongoose.disconnect();
  });
  test('registration hashes password, defaults to user, and returns a working token', async () => {
    const email = `phase3-${Date.now()}@example.test`;
    const response = await request(app).post('/api/auth/register').send({ name: 'Test Student', email, password: 'GoodPassword123', role: 'admin' });
    expect(response.status).toBe(201);
    created.push(response.body.user.id);
    const stored = await User.findById(response.body.user.id).select('+passwordHash');
    expect(stored.role).toBe('user');
    expect(stored.passwordHash).not.toBe('GoodPassword123');
    expect(await stored.verifyPassword('GoodPassword123')).toBe(true);
    expect(response.body.user).not.toHaveProperty('passwordHash');
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${response.body.token}`)).status).toBe(200);
    expect((await request(app).get('/api/admin/check').set('Authorization', `Bearer ${response.body.token}`)).status).toBe(403);
    expect((await request(app).post('/api/auth/login').send({ email, password: 'wrong' })).status).toBe(401);
    expect((await request(app).post('/api/auth/register').send({ name: 'Again', email, password: 'GoodPassword123' })).status).toBe(409);
  });
  test('invalid JWT configuration fails before a user is persisted', async () => {
    const previous = process.env.JWT_SECRET;
    process.env.JWT_SECRET = 'too-short';
    const email = `invalid-secret-${Date.now()}@example.test`;
    const before = await User.countDocuments({ email });
    const response = await request(app).post('/api/auth/register').send({ name: 'Should Not Persist', email, password: 'GoodPassword123' });
    expect(response.status).toBe(500);
    expect(await User.countDocuments({ email })).toBe(before);
    process.env.JWT_SECRET = previous;
  });
});
