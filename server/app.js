import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { authenticate, login, register, publicUser, requireAdmin, AppError } from './services/auth.js';
import { api } from './routes/api.js';

export const app = express();
app.disable('x-powered-by');
app.use(cors({ origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173' }));
app.use(express.json({ limit: '1mb' }));

app.get('/api/health', (_req, res) => res.json({ status: 'ok', database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected' }));
app.post('/api/auth/register', async (req, res, next) => {
  try { res.status(201).json(await register(req.body)); } catch (error) { next(error); }
});
app.post('/api/auth/login', async (req, res, next) => {
  try { res.json(await login(req.body)); } catch (error) { next(error); }
});
app.get('/api/auth/me', authenticate, (req, res) => res.json({ user: publicUser(req.user) }));
app.get('/api/admin/check', authenticate, requireAdmin, (_req, res) => res.json({ authorized: true }));
app.use('/api', api);

const clientDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../client/dist');
if (existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('*', (req, res, next) => req.path.startsWith('/api/') ? next() : res.sendFile(path.join(clientDist, 'index.html')));
}

app.use((_req, _res, next) => next(new AppError(404, 'Route not found')));
app.use((error, _req, res, _next) => {
  if (error.code === 11000) return res.status(409).json({ error: 'An account or record already exists' });
  if (error instanceof mongoose.Error.ValidationError || error instanceof mongoose.Error.CastError || error instanceof SyntaxError && error.status === 400) {
    return res.status(400).json({ error: 'Invalid input', details: error instanceof mongoose.Error.ValidationError ? Object.values(error.errors).map(e => e.message) : undefined });
  }
  if (error.status) return res.status(error.status).json({ error: error.message });
  console.error(error);
  res.status(500).json({ error: 'Internal server error' });
});
