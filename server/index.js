import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { createServer as createHttpsServer } from 'https';
import { readFileSync } from 'fs';
import bcrypt from 'bcryptjs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
// Load .env from server directory FIRST before any other imports use env vars
dotenv.config({ path: path.join(__dirname, '.env') });

import { connectDB, isDbConnected } from './config/db.js';
import authRoutes from './routes/auth.js';
import supplierRoutes from './routes/suppliers.js';
import vehicleRoutes from './routes/vehicles.js';
import scrapItemRoutes from './routes/scrapItems.js';
import transactionRoutes from './routes/transactions.js';
import stockRoutes from './routes/stock.js';
import targetRoutes from './routes/targets.js';
import paymentRoutes from './routes/payments.js';
import productionRoutes from './routes/production.js';
import universalRoutes from './routes/universal.js';
import { runSeed } from './scripts/seed.js';
import { authorizeSection } from './middleware/auth.js';
import { fallbackStore } from './config/fallbackStore.js';
import { getInitialAdmin, getJwtSecret, isBcryptHash } from './config/security.js';

const app = express();
const PORT = process.env.PORT || 5000;
const HOST = process.env.HOST || '127.0.0.1';

// Middleware
app.use(cors());
app.use(express.json({ limit: '15mb' }));

// Health Check
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    database: isDbConnected() ? 'connected' : 'disconnected/waiting',
    timestamp: new Date().toISOString(),
  });
});

// Mount Routes
app.use('/api/auth', authRoutes);
app.use('/api/suppliers', authorizeSection('suppliers'), supplierRoutes);
app.use('/api/vehicles', authorizeSection('vehicles'), vehicleRoutes);
app.use('/api/scrap-items', authorizeSection('scrap-items'), scrapItemRoutes);
app.use('/api/transactions', authorizeSection('transactions'), transactionRoutes);
app.use('/api/stock', authorizeSection('stock'), stockRoutes);
app.use('/api/targets', authorizeSection('targets'), targetRoutes);
app.use('/api/payments', authorizeSection('payments'), paymentRoutes);
app.use('/api/production', authorizeSection('production'), productionRoutes);
app.use('/api/query', universalRoutes);

// Root informational endpoint
app.get('/', (_req, res) => {
  res.send({
    message: 'Scrap & Casting Management Node.js + MongoDB API Server',
    version: '2.0.0',
    endpoints: [
      '/api/auth',
      '/api/suppliers',
      '/api/vehicles',
      '/api/scrap-items',
      '/api/transactions',
      '/api/stock',
      '/api/targets',
      '/api/payments',
      '/api/production',
      '/api/query',
    ],
  });
});

// Error handling middleware
app.use((err, _req, res, _next) => {
  console.error('[Server Error]', err);
  res.status(500).json({ error: err.message || 'Internal Server Error' });
});

// Start Server
async function startServer() {
  getJwtSecret();
  const initialAdmin = getInitialAdmin();
  await connectDB();

  // If connected to MongoDB, seed initial data if needed
  if (isDbConnected()) {
    try {
      await runSeed();
    } catch (seedErr) {
      console.warn('[Seed] Notice:', seedErr.message);
    }
  } else {
    const users = fallbackStore.getCollection('users');
    const hasHashedAccounts = users.some((user) => isBcryptHash(user.password));
    if (initialAdmin && !hasHashedAccounts) {
      const admin = {
        email: initialAdmin.email,
        password: await bcrypt.hash(initialAdmin.password, 10),
        full_name: 'Plant Management Admin',
        role: 'management',
        permissions: ['dashboard', 'transactions', 'payments', 'suppliers', 'scrap-items', 'vehicles', 'stock', 'production', 'targets', 'users'],
        permissions_configured: true,
      };
      const existing = users.find((user) => user.email.toLowerCase() === initialAdmin.email);
      if (existing) fallbackStore.update('users', existing.id || existing._id, admin);
      else fallbackStore.insert('users', admin);
    }
  }

  const normalizedHost = HOST.toLowerCase().replace(/^\[|\]$/g, '');
  const isLoopback = ['localhost', '127.0.0.1', '::1'].includes(normalizedHost);
  if (isLoopback) {
    app.listen(PORT, HOST, onListening);
  } else {
    const keyPath = process.env.TLS_KEY_PATH;
    const certPath = process.env.TLS_CERT_PATH;
    if (!keyPath || !certPath) {
      throw new Error('TLS_KEY_PATH and TLS_CERT_PATH are required when HOST is not a loopback address');
    }
    createHttpsServer({
      key: readFileSync(path.resolve(__dirname, keyPath)),
      cert: readFileSync(path.resolve(__dirname, certPath)),
    }, app);
    server.listen(PORT, HOST, onListening);
  }

  function onListening() {
    const protocol = isLoopback ? 'http' : 'https';
    console.log(`======================================================`);
    console.log(`🚀 Scrap Management Node.js + MongoDB Server is running`);
    console.log(`📡 URL: ${protocol}://${HOST}:${PORT}`);
    console.log(`🗄️ Database: ${isDbConnected() ? 'MongoDB Connected' : 'Waiting for MongoDB'}`);
    console.log(`======================================================`);
  }
}

startServer();

export default app;

