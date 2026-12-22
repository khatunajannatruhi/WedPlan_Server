const jwt = require('jsonwebtoken');
const { connectDB, getCollections } = require('../config/db');
const { findUserByAnyId, getEffectivePlan, toIdString } = require('../utils/helpers');

function getJwtSecret() {
  return process.env.JWT_SECRET || process.env.BETTER_AUTH_SECRET || '';
}

function extractToken(req) {
  const authHeader = req.headers?.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  if (req.cookies?.wedplan_token) {
    return req.cookies.wedplan_token;
  }
  return null;
}

async function verifyJWT(req, res, next) {
  try {
    const secret = getJwtSecret();
    if (!secret) {
      return res.status(500).json({ message: 'Server JWT configuration is missing.' });
    }

    const token = extractToken(req);
    if (!token) {
      return res.status(401).json({
        message: 'Authentication required. Please sign in.',
        code: 'UNAUTHORIZED',
      });
    }

    let decoded;
    try {
      decoded = jwt.verify(token, secret);
    } catch (err) {
      const expired = err.name === 'TokenExpiredError';
      return res.status(401).json({
        message: expired
          ? 'Your session has expired. Please sign in again.'
          : 'Invalid authentication token.',
        code: expired ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN',
      });
    }

    const userId = decoded?.sub || decoded?.userId || decoded?.id;
    if (!userId) {
      return res.status(401).json({ message: 'Invalid token payload.', code: 'INVALID_TOKEN' });
    }

    const db = await connectDB();
    const { users } = getCollections(db);
    let user = await findUserByAnyId(users, userId);

    if (!user && decoded?.email) {
      user = await users.findOne({ email: String(decoded.email).toLowerCase() });
    }

    if (!user) {
      return res.status(401).json({ message: 'Account no longer exists.', code: 'USER_NOT_FOUND' });
    }

    if (user.isBlocked) {
      return res.status(403).json({
        message: 'Your account has been suspended by an administrator. Please contact support.',
        code: 'ACCOUNT_BLOCKED',
      });
    }

    const effectivePlan = getEffectivePlan(user);
    req.user = {
      id: toIdString(user._id || user.id),
      email: user.email,
      name: user.name,
      image: user.image || '',
      role: user.role || 'customer',
      businessName: user.businessName || '',
      subscriptionPlan: effectivePlan,
      subscriptionExpiresAt: effectivePlan === 'premium' ? user.subscriptionExpiresAt || null : null,
      isBlocked: false,
      raw: user,
    };

    return next();
  } catch (err) {
    console.error('verifyJWT error:', err.message);
    return res.status(500).json({ message: 'Authentication verification failed.' });
  }
}

async function optionalAuth(req, _res, next) {
  try {
    const secret = getJwtSecret();
    const token = extractToken(req);
    if (!secret || !token) return next();

    const decoded = jwt.verify(token, secret);
    const userId = decoded?.sub || decoded?.userId || decoded?.id;
    if (!userId) return next();

    const db = await connectDB();
    const { users } = getCollections(db);
    const user = await findUserByAnyId(users, userId);
    if (user && !user.isBlocked) {
      const effectivePlan = getEffectivePlan(user);
      req.user = {
        id: toIdString(user._id || user.id),
        email: user.email,
        name: user.name,
        role: user.role || 'customer',
        subscriptionPlan: effectivePlan,
        isBlocked: false,
      };
    }
  } catch {
    // Ignore invalid optional token and continue as guest
  }
  return next();
}

function verifyRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: 'Authentication required.', code: 'UNAUTHORIZED' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        message: `Forbidden: requires ${allowedRoles.join(' or ')} access.`,
        code: 'FORBIDDEN',
      });
    }
    return next();
  };
}

module.exports = {
  getJwtSecret,
  verifyJWT,
  optionalAuth,
  verifyRole,
};
