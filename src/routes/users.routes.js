const express = require('express');
const { connectDB, getCollections } = require('../config/db');
const { verifyJWT } = require('../middleware/auth');
const { validateProfileUpdate } = require('../utils/validators');
const { buildIdQuery, sanitizeUser } = require('../utils/helpers');

const router = express.Router();

// Get logged-in user's full profile (fresh from MongoDB)
router.get('/users/me', verifyJWT, async (req, res, next) => {
  try {
    return res.json({
      user: sanitizeUser(req.user.raw, { includePrivate: true }),
    });
  } catch (err) {
    return next(err);
  }
});

// Update profile (strictly forbids changing role, isBlocked, subscriptionPlan, email)
router.patch('/users/me', verifyJWT, async (req, res, next) => {
  try {
    const { errors, data } = validateProfileUpdate(req.body || {});
    if (errors.length > 0) {
      return res.status(400).json({ message: errors[0], errors });
    }

    if (Object.keys(data).length === 0) {
      return res.status(400).json({ message: 'No valid profile fields provided to update.' });
    }

    // Explicitly disallow vendor-only field abuse or privilege escalation
    if (req.user.role !== 'vendor') {
      delete data.businessName;
    }

    data.updatedAt = new Date();

    const db = await connectDB();
    const { users } = getCollections(db);

    const query = buildIdQuery(req.user.id);
    await users.updateOne(query, { $set: data });

    const updated = await users.findOne(query);
    return res.json({
      message: 'Profile updated successfully.',
      user: sanitizeUser(updated, { includePrivate: true }),
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
