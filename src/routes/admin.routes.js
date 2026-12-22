const express = require('express');
const { ObjectId } = require('mongodb');
const { connectDB, getCollections } = require('../config/db');
const {
  SERVICE_STATUS,
  TRANSACTION_STATUS,
  FREE_PLAN_MAX_SERVICES,
} = require('../config/constants');
const { verifyJWT, verifyRole } = require('../middleware/auth');
const { attachVendors } = require('./services.routes');
const {
  escapeRegex,
  isValidObjectId,
  toIdString,
  findUserByAnyId,
  isPremiumVendor,
  sanitizeUser,
  sanitizeVendorPublic,
} = require('../utils/helpers');

const router = express.Router();

// All admin routes strictly enforce verified JWT + admin role
router.use('/admin', verifyJWT, verifyRole('admin'));

// Admin overview statistics
router.get('/admin/overview', async (_req, res, next) => {
  try {
    const db = await connectDB();
    const { users, services, transactions, bookings } = getCollections(db);

    const [
      totalUsers,
      totalVendors,
      totalCustomers,
      blockedUsers,
      totalServices,
      pendingServices,
      approvedServices,
      totalBookings,
      totalTransactions,
      revenueAgg,
      recentPendingRaw,
    ] = await Promise.all([
      users.countDocuments({}),
      users.countDocuments({ role: 'vendor' }),
      users.countDocuments({ role: 'customer' }),
      users.countDocuments({ isBlocked: true }),
      services.countDocuments({}),
      services.countDocuments({ status: SERVICE_STATUS.PENDING }),
      services.countDocuments({ status: SERVICE_STATUS.APPROVED }),
      bookings.countDocuments({}),
      transactions.countDocuments({}),
      transactions
        .aggregate([
          { $match: { status: TRANSACTION_STATUS.PAID } },
          { $group: { _id: null, total: { $sum: '$amount' } } },
        ])
        .toArray(),
      services.find({ status: SERVICE_STATUS.PENDING }).sort({ createdAt: -1 }).limit(5).toArray(),
    ]);

    const recentPendingServices = await attachVendors(users, recentPendingRaw);

    return res.json({
      stats: {
        totalUsers,
        totalVendors,
        totalCustomers,
        blockedUsers,
        totalServices,
        pendingServices,
        approvedServices,
        totalBookings,
        totalTransactions,
        totalRevenue: Math.round((revenueAgg[0]?.total || 0) * 100) / 100,
      },
      recentPendingServices,
    });
  } catch (err) {
    return next(err);
  }
});

// List, search, and filter all registered users
router.get('/admin/users', async (req, res, next) => {
  try {
    const db = await connectDB();
    const { users } = getCollections(db);

    const { search = '', role = '', blocked = '' } = req.query;
    const filter = {};

    if (role && ['customer', 'vendor', 'admin'].includes(role)) {
      filter.role = role;
    }

    if (blocked === 'true') filter.isBlocked = true;
    else if (blocked === 'false') filter.isBlocked = { $ne: true };

    if (search && String(search).trim()) {
      const rx = { $regex: escapeRegex(String(search).trim()), $options: 'i' };
      filter.$or = [{ name: rx }, { email: rx }, { businessName: rx }];
    }

    const docs = await users.find(filter).sort({ createdAt: -1 }).toArray();
    return res.json({
      users: docs.map((u) => sanitizeUser(u, { includePrivate: true })),
    });
  } catch (err) {
    return next(err);
  }
});

// Detailed view for a single user
router.get('/admin/users/:id', async (req, res, next) => {
  try {
    const { id } = req.params;
    const db = await connectDB();
    const { users, services, bookings, transactions } = getCollections(db);

    const user = await findUserByAnyId(users, id);
    if (!user) {
      return res.status(404).json({ message: 'User not found.' });
    }

    const uid = toIdString(user._id || user.id);
    const [servicesCount, bookingsCount, transactionsCount] = await Promise.all([
      services.countDocuments({ vendorId: uid }),
      bookings.countDocuments({ $or: [{ customerId: uid }, { vendorId: uid }] }),
      transactions.countDocuments({ vendorId: uid }),
    ]);

    return res.json({
      user: sanitizeUser(user, { includePrivate: true }),
      metrics: { servicesCount, bookingsCount, transactionsCount },
    });
  } catch (err) {
    return next(err);
  }
});

// Block or unblock a user (cannot block self or another admin)
router.patch('/admin/users/:id/block', async (req, res, next) => {
  try {
    const { id } = req.params;
    const { isBlocked } = req.body || {};

    if (typeof isBlocked !== 'boolean') {
      return res.status(400).json({ message: 'isBlocked must be a boolean.' });
    }

    const db = await connectDB();
    const { users } = getCollections(db);

    const target = await findUserByAnyId(users, id);
    if (!target) {
      return res.status(404).json({ message: 'User not found.' });
    }

    const targetId = toIdString(target._id || target.id);
    if (targetId === req.user.id) {
      return res.status(400).json({ message: 'You cannot block your own admin account.' });
    }
    if (target.role === 'admin') {
      return res.status(403).json({ message: 'Admin accounts cannot be blocked.' });
    }

    await users.updateOne(
      { _id: target._id },
      { $set: { isBlocked, updatedAt: new Date() } }
    );

    const updated = await users.findOne({ _id: target._id });
    return res.json({
      message: isBlocked ? 'User has been blocked.' : 'User has been unblocked.',
      user: sanitizeUser(updated, { includePrivate: true }),
    });
  } catch (err) {
    return next(err);
  }
});

// List all services for moderation
router.get('/admin/services', async (req, res, next) => {
  try {
    const db = await connectDB();
    const { services, users } = getCollections(db);

    const { status = '', category = '', search = '' } = req.query;
    const filter = {};

    if (status && Object.values(SERVICE_STATUS).includes(status)) {
      filter.status = status;
    }
    if (category && category !== 'all') {
      filter.category = String(category).trim();
    }
    if (search && String(search).trim()) {
      const rx = { $regex: escapeRegex(String(search).trim()), $options: 'i' };
      filter.$or = [{ serviceName: rx }, { location: rx }, { category: rx }];
    }

    const docs = await services.find(filter).sort({ createdAt: -1 }).toArray();
    const enriched = await attachVendors(users, docs);

    return res.json({ services: enriched });
  } catch (err) {
    return next(err);
  }
});

// Approve, reject, deactivate, or reset service status
router.patch('/admin/services/:id/status', async (req, res, next) => {
  try {
    const { id } = req.params;
    const { status } = req.body || {};

    if (!isValidObjectId(id)) {
      return res.status(400).json({ message: 'Invalid service ID format.' });
    }

    if (!Object.values(SERVICE_STATUS).includes(status)) {
      return res.status(400).json({
        message: `Status must be one of: ${Object.values(SERVICE_STATUS).join(', ')}`,
      });
    }

    const db = await connectDB();
    const { services, users } = getCollections(db);

    const existing = await services.findOne({ _id: new ObjectId(id) });
    if (!existing) {
      return res.status(404).json({ message: 'Service not found.' });
    }

    // Enforce free vendor 3-active-service cap during admin approval
    if (status === SERVICE_STATUS.APPROVED && existing.status !== SERVICE_STATUS.APPROVED) {
      const vendor = await findUserByAnyId(users, existing.vendorId);
      if (vendor && !isPremiumVendor(vendor)) {
        const activeCount = await services.countDocuments({
          vendorId: toIdString(existing.vendorId),
          status: SERVICE_STATUS.APPROVED,
        });
        if (activeCount >= FREE_PLAN_MAX_SERVICES) {
          return res.status(400).json({
            message: `This free-plan vendor already has ${FREE_PLAN_MAX_SERVICES} approved services. They must upgrade to Premium before more services can be approved.`,
            code: 'VENDOR_LIMIT_REACHED',
          });
        }
      }
    }

    await services.updateOne(
      { _id: existing._id },
      { $set: { status, updatedAt: new Date() } }
    );

    const updated = await services.findOne({ _id: existing._id });
    return res.json({
      message: `Service status updated to "${status}".`,
      service: {
        ...updated,
        _id: toIdString(updated._id),
      },
    });
  } catch (err) {
    return next(err);
  }
});

// Delete inappropriate service
router.delete('/admin/services/:id', async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ message: 'Invalid service ID format.' });
    }

    const db = await connectDB();
    const { services, bookings } = getCollections(db);

    const existing = await services.findOne({ _id: new ObjectId(id) });
    if (!existing) {
      return res.status(404).json({ message: 'Service not found.' });
    }

    await services.deleteOne({ _id: existing._id });
    await bookings.updateMany(
      { serviceId: id, status: 'pending' },
      { $set: { status: 'cancelled', updatedAt: new Date() } }
    );

    return res.json({ message: 'Service removed successfully.' });
  } catch (err) {
    return next(err);
  }
});

// Read-only platform transactions (NO manual edit route exists by design)
router.get('/admin/transactions', async (req, res, next) => {
  try {
    const db = await connectDB();
    const { transactions, users } = getCollections(db);

    const filter = {};
    if (req.query.status && Object.values(TRANSACTION_STATUS).includes(req.query.status)) {
      filter.status = req.query.status;
    }

    const docs = await transactions.find(filter).sort({ createdAt: -1 }).toArray();
    const vendorIds = [...new Set(docs.map((t) => toIdString(t.vendorId)).filter(Boolean))];

    const queries = [];
    for (const id of vendorIds) {
      queries.push({ _id: id }, { id });
      if (isValidObjectId(id)) queries.push({ _id: new ObjectId(id) });
    }

    const vendors = queries.length > 0 ? await users.find({ $or: queries }).toArray() : [];
    const vendorMap = new Map();
    for (const v of vendors) {
      const clean = {
        ...sanitizeVendorPublic(v),
        email: v.email || '',
      };
      vendorMap.set(toIdString(v._id), clean);
      if (v.id) vendorMap.set(toIdString(v.id), clean);
    }

    return res.json({
      transactions: docs.map((t) => ({
        ...t,
        _id: toIdString(t._id),
        vendor: vendorMap.get(toIdString(t.vendorId)) || {
          id: toIdString(t.vendorId),
          name: 'Vendor',
          businessName: 'Vendor',
          email: '',
        },
      })),
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
