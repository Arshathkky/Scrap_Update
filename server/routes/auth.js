import express from 'express';
import jwt from 'jsonwebtoken';
import { isDbConnected } from '../config/db.js';
import { fallbackStore } from '../config/fallbackStore.js';
import { User } from '../models/User.js';
import { requireAuth, authorizeManagement } from '../middleware/auth.js';

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET || 'scrap_management_secret_key_2026';

const ROLE_PERMISSIONS = {
  management: ['dashboard', 'transactions', 'payments', 'suppliers', 'scrap-items', 'vehicles', 'stock', 'production', 'targets', 'users'],
  scrap_controller: ['dashboard', 'transactions', 'payments', 'suppliers', 'scrap-items', 'vehicles', 'stock'],
  production: ['dashboard', 'stock', 'production'],
};

export function getEffectivePermissions(user) {
  const basePermissions = Array.isArray(user?.permissions) ? user.permissions : [];
  if (user?.permissions_configured === true) return basePermissions;
  if (basePermissions.length > 0) return basePermissions;
  return ROLE_PERMISSIONS[user?.role] || [];
}

function generateToken(user) {
  return jwt.sign(
    {
      id: user.id || user._id,
      email: user.email,
      role: user.role,
      full_name: user.full_name,
      permissions: getEffectivePermissions(user),
    },
    JWT_SECRET,
    { expiresIn: '30d' }
  );
}

// POST /api/auth/register
router.post('/register', authorizeManagement, async (req, res) => {
  try {
    const { email, password, full_name, role, permissions, permissions_configured } = req.body;
    if (!email || !password || !full_name) {
      return res.status(400).json({ error: 'Email, password, and full name are required' });
    }

    if (isDbConnected()) {
      const existingUser = await User.findOne({ email: email.toLowerCase() });
      if (existingUser) {
        return res.status(400).json({ error: 'User with this email already exists' });
      }

      const user = new User({
        email,
        password,
        full_name,
        role: role || 'scrap_controller',
        permissions: Array.isArray(permissions) ? permissions : [],
        permissions_configured: permissions_configured === true || Array.isArray(permissions),
      });
      await user.save();

      const token = generateToken(user);
      return res.status(201).json({
        user: {
          id: user.id,
          email: user.email,
          full_name: user.full_name,
          role: user.role,
          created_at: user.created_at,
        },
        token,
      });
    } else {
      const users = fallbackStore.getCollection('users');
      const existing = users.find((u) => u.email.toLowerCase() === email.toLowerCase());
      if (existing) {
        return res.status(400).json({ error: 'User with this email already exists' });
      }
      const user = fallbackStore.insert('users', {
        email: email.toLowerCase(),
        password,
        full_name,
        role: role || 'scrap_controller',
        permissions: Array.isArray(permissions) ? permissions : [],
        permissions_configured: permissions_configured === true || Array.isArray(permissions),
      });
      const token = generateToken(user);
      return res.status(201).json({ user, token });
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    if (isDbConnected()) {
      const user = await User.findOne({ email: email.toLowerCase() });
      if (!user) {
        return res.status(401).json({ error: 'Invalid email or password' });
      }

      const isMatch = await user.comparePassword(password);
      if (!isMatch) {
        return res.status(401).json({ error: 'Invalid email or password' });
      }

      const token = generateToken(user);
      return res.json({
        user: {
          id: user.id,
          email: user.email,
          full_name: user.full_name,
          role: user.role,
          permissions: getEffectivePermissions(user),
          created_at: user.created_at,
        },
        token,
      });
    } else {
      const users = fallbackStore.getCollection('users');
      const user = users.find((u) => u.email.toLowerCase() === email.toLowerCase());
      if (!user) {
        return res.status(401).json({ error: 'Invalid email or password' });
      }
      // Demo passwords or direct match
      const validPasswords = ['admin123', 'controller123', 'production123', user.password];
      if (!validPasswords.includes(password)) {
        return res.status(401).json({ error: 'Invalid email or password' });
      }
      const token = generateToken(user);
      return res.json({ user: { ...user, permissions: getEffectivePermissions(user) }, token });
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/auth/me
router.get('/me', requireAuth, async (req, res) => {
  try {
    if (isDbConnected()) {
      const user = await User.findById(req.user.id || req.user._id).select('-password');
      if (!user) {
        return res.json({ user: req.user });
      }
      return res.json({
        user: {
          id: user.id,
          email: user.email,
          full_name: user.full_name,
          role: user.role,
          permissions: getEffectivePermissions(user),
          created_at: user.created_at,
        },
      });
    } else {
      const users = fallbackStore.getCollection('users');
      const user = users.find((u) => u.id === req.user.id || u.email === req.user.email);
      return res.json({ user: user ? { ...user, permissions: getEffectivePermissions(user) } : req.user });
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
