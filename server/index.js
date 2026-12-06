
import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load .env from server directory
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
import {
  getInitialAdmin,
  getJwtSecret,
  isBcryptHash
} from './config/security.js';

const app = express();

// Render automatically provides PORT
const PORT = Number(process.env.PORT) || 5000;

// Render requires listening on 0.0.0.0
const HOST = process.env.HOST || '0.0.0.0';

// Middleware
app.use(cors());
app.use(express.json({ limit: '15mb' }));

// Health Check
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    database: isDbConnected() ? 'connected' : 'disconnected',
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
  res.json({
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
      '/api/health',
    ],
  });
});

// Error handling middleware
app.use((err, _req, res, _next) => {
  console.error('[Server Error]', err);

  res.status(500).json({
    error: err.message || 'Internal Server Error',
  });
});

// Start Server
async function startServer() {
  try {
    // Validate JWT configuration
    getJwtSecret();

    const initialAdmin = getInitialAdmin();

    // Connect to MongoDB
    await connectDB();

    // Seed initial data if MongoDB is connected
    if (isDbConnected()) {
      try {
        await runSeed();
        console.log('[Seed] Initial data check completed');
      } catch (seedErr) {
        console.warn('[Seed] Notice:', seedErr.message);
      }
    } else {
      console.warn('[MongoDB] Database unavailable.');

      // Fallback admin initialization
      const users = fallbackStore.getCollection('users');

      const hasHashedAccounts = users.some(
        (user) => isBcryptHash(user.password)
      );

      if (initialAdmin && !hasHashedAccounts) {
        const admin = {
          email: initialAdmin.email,
          password: await bcrypt.hash(initialAdmin.password, 10),
          full_name: 'Plant Management Admin',
          role: 'management',
          permissions: [
            'dashboard',
            'transactions',
            'payments',
            'suppliers',
            'scrap-items',
            'vehicles',
            'stock',
            'production',
            'targets',
            'users',
          ],
          permissions_configured: true,
        };

        const existing = users.find(
          (user) => user.email.toLowerCase() === initialAdmin.email
        );

        if (existing) {
          fallbackStore.update(
            'users',
            existing.id || existing._id,
            admin
          );
        } else {
          fallbackStore.insert('users', admin);
        }
      }
    }

    // Start HTTP server
    // Render handles external HTTPS through its proxy.
    const server = app.listen(PORT, HOST, () => {
      console.log('======================================================');
      console.log('🚀 Scrap Management Node.js + MongoDB Server is running');
      console.log(`📡 Host: ${HOST}`);
      console.log(`🔌 Port: ${PORT}`);
      console.log(
        `🗄️ Database: ${isDbConnected() ? 'MongoDB Connected' : 'Waiting for MongoDB'
        }`
      );
      console.log('======================================================');
    });

    server.on('error', (error) => {
      console.error('[Server] Listening error:', error);
      process.exit(1);
    });

  } catch (error) {
    console.error('[Startup Error]', error);
    process.exit(1);
  }
}

startServer();

export default app;
