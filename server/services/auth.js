import jwt from 'jsonwebtoken';
import { User } from '../models/index.js';

export class AppError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const publicUser = user => ({ id: user.id, name: user.name, email: user.email, role: user.role, status: user.status });
export function validateJWTSecret() {
  if (typeof process.env.JWT_SECRET !== 'string' || process.env.JWT_SECRET.length < 32) {
    throw new AppError(500, 'Authentication configuration is invalid');
  }
  return process.env.JWT_SECRET;
}
const issueToken = user => {
  return jwt.sign({ sub: user.id, ver: user.tokenVersion ?? 0 }, validateJWTSecret(), { expiresIn: '7d' });
};

export async function register({ name, email, password } = {}) {
  if (typeof name !== 'string' || typeof email !== 'string' || typeof password !== 'string') throw new AppError(400, 'Name, email, and password are required');
  validateJWTSecret();
  const user = new User({ name, email, password, role: 'user' });
  await user.save();
  return { user: publicUser(user), token: issueToken(user) };
}

export async function login({ email, password } = {}) {
  if (typeof email !== 'string' || typeof password !== 'string') throw new AppError(400, 'Email and password are required');
  const user = await User.findOne({ email: email.trim().toLowerCase() }).select('+passwordHash +tokenVersion');
  if (!user || user.status !== 'active' || !(await user.verifyPassword(password))) throw new AppError(401, 'Invalid credentials');
  return { user: publicUser(user), token: issueToken(user) };
}

export async function authenticate(req, _res, next) {
  try {
    const match = /^Bearer (\S+)$/.exec(req.headers.authorization || '');
    if (!match) throw new AppError(401, 'Authentication required');
    const payload = jwt.verify(match[1], process.env.JWT_SECRET);
    const user = await User.findById(payload.sub).select('+tokenVersion');
    if (!user || user.status !== 'active' || payload.ver !== user.tokenVersion) throw new AppError(401, 'Authentication required');
    req.user = user;
    next();
  } catch (error) { next(error instanceof jwt.JsonWebTokenError ? new AppError(401, 'Invalid token') : error); }
}

export function requireAdmin(req, _res, next) {
  next(req.user?.role === 'admin' ? undefined : new AppError(403, 'Forbidden'));
}

export { publicUser };
