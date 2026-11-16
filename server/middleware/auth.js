import jwt from 'jsonwebtoken';
import { User } from '../models/User.js';
import { isDbConnected } from '../config/db.js';
import { fallbackStore } from '../config/fallbackStore.js';

const JWT_SECRET = process.env.JWT_SECRET || 'scrap_management_secret_key_2026';

export async function requireAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const token = authHeader.split(' ')[1];
    const decoded = jwt.verify(token, JWT_SECRET);
    
    const user = isDbConnected()
      ? await User.findById(decoded.id).select('-password')
      : fallbackStore.findOne('users', { id: decoded.id });
    if (!user) {
      return res.status(401).json({ error: 'User account not found' });
    }
    req.user = user;
    next();
  } catch (error) {
    return res.status(401).json({ error: 'Invalid or expired authentication token' });
  }
}

export function optionalAuth(req, _res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.split(' ')[1];
      const decoded = jwt.verify(token, JWT_SECRET);
      req.user = decoded;
    }
  } catch {
    // Continue unauthenticated
  }
  next();
}

export function authorizeSection(section) {
  return (req, res, next) => {
    requireAuth(req, res, () => {
      if (req.user.role === 'management') return next();
      if (section === 'users') {
        return res.status(403).json({ error: 'Only management can manage users' });
      }

      const actionByMethod = {
        GET: 'view',
        POST: 'create',
        PUT: 'edit',
        PATCH: 'edit',
        DELETE: 'delete',
      };
      const action = actionByMethod[req.method];
      const permissions = Array.isArray(req.user.permissions) ? req.user.permissions : [];
      if (action && (permissions.includes(section) || permissions.includes(`${section}:${action}`))) {
        return next();
      }
      return res.status(403).json({ error: `Permission denied for ${section}:${action || req.method}` });
    });
  };
}

export function authorizeManagement(req, res, next) {
  requireAuth(req, res, () => {
    if (req.user.role !== 'management') {
      return res.status(403).json({ error: 'Only management can manage users' });
    }
    next();
  });
}

