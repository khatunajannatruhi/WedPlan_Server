const express = require('express');
const jwt = require('jsonwebtoken');
const { connectDB, getCollections } = require('../config/db');
const { getJwtSecret } = require('../middleware/auth');
const { findUserByAnyId, sanitizeUser, toIdString } = require('../utils/helpers');

const router = express.Router();

/**
 * Exchange a verified Better Auth session token (stored in MongoDB `session` collection)
 * for a signed Express API JWT. Never trusts a bare email/role from the request body.
 */
router.post('/jwt', async (req, res, next) => {
  try {
    const secret = getJwtSecret();
    if (!secret) {
      return res.status(500).json({ message: 'JWT secret is not configured.' });
    }

    const sessionToken =
      req.body?.sessionToken ||
      req.headers?.['x-session-token'] ||
      req.cookies?.['better-auth.session_token']?.split('.')[0] ||
      req.cookies?.['__Secure-better-auth.session_token']?.split('.')[0];

    if (!sessionToken || typeof sessionToken !== 'string') {
      return res.status(401).json({
        message: 'A valid session token is required to obtain an API token.',
        code: 'SESSION_TOKEN_REQUIRED',
      });
    }

    const db = await connectDB();
    const { sessions, users } = getCollections(db);

    const cleanToken = sessionToken.includes('.') ? sessionToken.split('.')[0] : sessionToken;
    const sessionDoc = await sessions.findOne({
      $or: [{ token: sessionToken }, { token: cleanToken }],
    });

    if (!sessionDoc) {
      return res.status(401).json({
        message: 'Invalid or unrecognized session.',
        code: 'INVALID_SESSION',
      });
    }

    if (sessionDoc.expiresAt && new Date(sessionDoc.expiresAt).getTime() < Date.now()) {
      return res.status(401).json({
        message: 'Session has expired. Please sign in again.',
        code: 'SESSION_EXPIRED',
      });
    }

    const user = await findUserByAnyId(users, sessionDoc.userId);
    if (!user) {
      return res.status(401).json({ message: 'Account not found.', code: 'USER_NOT_FOUND' });
    }

    if (user.isBlocked) {
      return res.status(403).json({
        message: 'Your account has been suspended by an administrator.',
        code: 'ACCOUNT_BLOCKED',
      });
    }

    const userId = toIdString(user._id || user.id);
    const token = jwt.sign(
      {
        sub: userId,
        email: user.email,
        role: user.role || 'customer',
      },
      secret,
      { expiresIn: '7d' }
    );

    res.cookie('wedplan_token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    return res.json({
      token,
      user: sanitizeUser(user, { includePrivate: true }),
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/jwt/logout', (_req, res) => {
  res.clearCookie('wedplan_token', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
  });
  return res.json({ message: 'Logged out successfully.' });
});

module.exports = router;
