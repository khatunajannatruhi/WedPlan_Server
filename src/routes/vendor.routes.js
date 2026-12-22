const express = require('express');
const { ObjectId } = require('mongodb');
const { connectDB, getCollections } = require('../config/db');
const {
  SERVICE_STATUS,
  BOOKING_STATUS,
  FREE_PLAN_MAX_SERVICES,
} = require('../config/constants');
const { verifyJWT, verifyRole } = require('../middleware/auth');
const {
  isValidObjectId,
  toIdString,
  getEffectivePlan,
  isPremiumVendor,
  sanitizeUser,
} = require('../utils/helpers');

const router = express.Router();

// All routes require authenticated non-blocked vendor
router.use('/vendor', verifyJWT, verifyRole('vendor'));

// Vendor dashboard overview metrics
router.get('/vendor/overview', async (req, res, next) => {
  try {
    const db = await connectDB();
    const { services, bookings } = getCollections(db);

    const [
      totalServices,
      activeServices,
      pendingServices,
      rejectedServices,
      pendingBookings,
      acceptedBookings,
      recentBookingsRaw,
    ] = await Promise.all([
      services.countDocuments({ vendorId: req.user.id }),
      services.countDocuments({ vendorId: req.user.id, status: SERVICE_STATUS.APPROVED }),
      services.countDocuments({ vendorId: req.user.id, status: SERVICE_STATUS.PENDING }),
      services.countDocuments({ vendorId: req.user.id, status: SERVICE_STATUS.REJECTED }),
      bookings.countDocuments({ vendorId: req.user.id, status: BOOKING_STATUS.PENDING }),
      bookings.countDocuments({ vendorId: req.user.id, status: BOOKING_STATUS.ACCEPTED }),
      bookings.find({ vendorId: req.user.id }).sort({ createdAt: -1 }).limit(5).toArray(),
    ]);

    const premium = isPremiumVendor(req.user.raw);
    const countedTowardFree = activeServices + pendingServices;
    const recentBookings = await populateVendorBookings(db, recentBookingsRaw);

    return res.json({
      stats: {
        totalServices,
        activeServices,
        pendingServices,
        rejectedServices,
        pendingBookings,
        acceptedBookings,
        subscriptionPlan: getEffectivePlan(req.user.raw),
        subscriptionExpiresAt: premium ? req.user.raw.subscriptionExpiresAt || null : null,
        freePlanLimit: FREE_PLAN_MAX_SERVICES,
        freeSlotsUsed: Math.min(FREE_PLAN_MAX_SERVICES, countedTowardFree),
        canAddMore: premium || countedTowardFree < FREE_PLAN_MAX_SERVICES,
      },
      recentBookings,
    });
  } catch (err) {
    return next(err);
  }
});

// List all services belonging to logged-in vendor
router.get('/vendor/services', async (req, res, next) => {
  try {
    const db = await connectDB();
    const { services } = getCollections(db);

    const docs = await services
      .find({ vendorId: req.user.id })
      .sort({ createdAt: -1 })
      .toArray();

    return res.json({
      services: docs.map((s) => ({
        ...s,
        _id: toIdString(s._id),
        vendorId: toIdString(s.vendorId),
      })),
    });
  } catch (err) {
    return next(err);
  }
});

async function populateVendorBookings(db, bookingDocs) {
  if (bookingDocs.length === 0) return [];
  const { services, users } = getCollections(db);

  const serviceIds = [...new Set(bookingDocs.map((b) => toIdString(b.serviceId)).filter(isValidObjectId))];
  const customerIds = [...new Set(bookingDocs.map((b) => toIdString(b.customerId)).filter(Boolean))];

  const customerQueries = [];
  for (const id of customerIds) {
    customerQueries.push({ _id: id }, { id });
    if (isValidObjectId(id)) customerQueries.push({ _id: new ObjectId(id) });
  }

  const [serviceDocs, customerDocs] = await Promise.all([
    serviceIds.length > 0
      ? services.find({ _id: { $in: serviceIds.map((id) => new ObjectId(id)) } }).toArray()
      : [],
    customerQueries.length > 0
      ? users.find({ $or: customerQueries }).toArray()
      : [],
  ]);

  const serviceMap = new Map(serviceDocs.map((s) => [toIdString(s._id), {
    _id: toIdString(s._id),
    serviceName: s.serviceName,
    category: s.category,
    price: s.price,
    location: s.location,
    images: s.images || [],
  }]));

  const customerMap = new Map();
  for (const c of customerDocs) {
    const clean = sanitizeUser(c, { includePrivate: true });
    customerMap.set(toIdString(c._id), clean);
    if (c.id) customerMap.set(toIdString(c.id), clean);
  }

  return bookingDocs.map((b) => ({
    ...b,
    _id: toIdString(b._id),
    serviceId: toIdString(b.serviceId),
    vendorId: toIdString(b.vendorId),
    customerId: toIdString(b.customerId),
    service: serviceMap.get(toIdString(b.serviceId)) || null,
    customer: customerMap.get(toIdString(b.customerId)) || {
      id: toIdString(b.customerId),
      name: 'Customer',
      email: '',
      image: '',
    },
  }));
}

// Booking requests for logged-in vendor's services
router.get('/vendor/bookings', async (req, res, next) => {
  try {
    const db = await connectDB();
    const { bookings } = getCollections(db);

    const filter = { vendorId: req.user.id };
    if (req.query.status && Object.values(BOOKING_STATUS).includes(req.query.status)) {
      filter.status = req.query.status;
    }

    const docs = await bookings.find(filter).sort({ createdAt: -1 }).toArray();
    const populated = await populateVendorBookings(db, docs);

    return res.json({ bookings: populated });
  } catch (err) {
    return next(err);
  }
});

// Accept or reject a pending booking request
router.patch('/vendor/bookings/:id', async (req, res, next) => {
  try {
    const { id } = req.params;
    const { status } = req.body || {};

    if (!isValidObjectId(id)) {
      return res.status(400).json({ message: 'Invalid booking ID format.' });
    }

    if (![BOOKING_STATUS.ACCEPTED, BOOKING_STATUS.REJECTED].includes(status)) {
      return res.status(400).json({
        message: 'Status must be either "accepted" or "rejected".',
      });
    }

    const db = await connectDB();
    const { bookings } = getCollections(db);

    const booking = await bookings.findOne({ _id: new ObjectId(id) });
    if (!booking) {
      return res.status(404).json({ message: 'Booking request not found.' });
    }

    if (toIdString(booking.vendorId) !== req.user.id) {
      return res.status(403).json({
        message: 'Forbidden: you cannot modify booking requests belonging to another vendor.',
        code: 'FORBIDDEN',
      });
    }

    if (booking.status !== BOOKING_STATUS.PENDING) {
      return res.status(400).json({
        message: `This booking request has already been ${booking.status} and cannot be processed again.`,
        code: 'INVALID_STATUS_TRANSITION',
      });
    }

    await bookings.updateOne(
      { _id: booking._id, status: BOOKING_STATUS.PENDING },
      { $set: { status, updatedAt: new Date() } }
    );

    const updated = await bookings.findOne({ _id: booking._id });
    return res.json({
      message: `Booking request ${status} successfully.`,
      booking: {
        ...updated,
        _id: toIdString(updated._id),
      },
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
