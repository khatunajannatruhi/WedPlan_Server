const express = require('express');
const { ObjectId } = require('mongodb');
const { connectDB, getCollections } = require('../config/db');
const { SERVICE_STATUS, BOOKING_STATUS } = require('../config/constants');
const { verifyJWT, verifyRole } = require('../middleware/auth');
const { validateBookingInput } = require('../utils/validators');
const { isValidObjectId, toIdString, sanitizeVendorPublic } = require('../utils/helpers');

const router = express.Router();

async function populateCustomerBookings(db, bookingDocs) {
  if (bookingDocs.length === 0) return [];
  const { services, users } = getCollections(db);

  const serviceIds = [...new Set(bookingDocs.map((b) => toIdString(b.serviceId)).filter(isValidObjectId))];
  const vendorIds = [...new Set(bookingDocs.map((b) => toIdString(b.vendorId)).filter(Boolean))];

  const vendorQueries = [];
  for (const id of vendorIds) {
    vendorQueries.push({ _id: id }, { id });
    if (isValidObjectId(id)) vendorQueries.push({ _id: new ObjectId(id) });
  }

  const [serviceDocs, vendorDocs] = await Promise.all([
    serviceIds.length > 0
      ? services.find({ _id: { $in: serviceIds.map((id) => new ObjectId(id)) } }).toArray()
      : [],
    vendorQueries.length > 0 ? users.find({ $or: vendorQueries }).toArray() : [],
  ]);

  const serviceMap = new Map(serviceDocs.map((s) => [toIdString(s._id), {
    _id: toIdString(s._id),
    serviceName: s.serviceName,
    category: s.category,
    price: s.price,
    location: s.location,
    images: s.images || [],
  }]));

  const vendorMap = new Map();
  for (const v of vendorDocs) {
    const clean = sanitizeVendorPublic(v);
    vendorMap.set(toIdString(v._id), clean);
    if (v.id) vendorMap.set(toIdString(v.id), clean);
  }

  return bookingDocs.map((b) => ({
    ...b,
    _id: toIdString(b._id),
    serviceId: toIdString(b.serviceId),
    vendorId: toIdString(b.vendorId),
    customerId: toIdString(b.customerId),
    service: serviceMap.get(toIdString(b.serviceId)) || null,
    vendor: vendorMap.get(toIdString(b.vendorId)) || {
      id: toIdString(b.vendorId),
      name: 'WedPlan Vendor',
      businessName: 'WedPlan Vendor',
      image: '',
      subscriptionPlan: 'free',
    },
  }));
}

// Customer dashboard overview
router.get('/customer/overview', verifyJWT, verifyRole('customer'), async (req, res, next) => {
  try {
    const db = await connectDB();
    const { bookings } = getCollections(db);

    const [
      totalBookings,
      pendingBookings,
      acceptedBookings,
      rejectedBookings,
      cancelledBookings,
      recentRaw,
    ] = await Promise.all([
      bookings.countDocuments({ customerId: req.user.id }),
      bookings.countDocuments({ customerId: req.user.id, status: BOOKING_STATUS.PENDING }),
      bookings.countDocuments({ customerId: req.user.id, status: BOOKING_STATUS.ACCEPTED }),
      bookings.countDocuments({ customerId: req.user.id, status: BOOKING_STATUS.REJECTED }),
      bookings.countDocuments({ customerId: req.user.id, status: BOOKING_STATUS.CANCELLED }),
      bookings.find({ customerId: req.user.id }).sort({ createdAt: -1 }).limit(5).toArray(),
    ]);

    const recentBookings = await populateCustomerBookings(db, recentRaw);

    return res.json({
      stats: {
        totalBookings,
        pendingBookings,
        acceptedBookings,
        rejectedBookings,
        cancelledBookings,
      },
      recentBookings,
    });
  } catch (err) {
    return next(err);
  }
});

// Customer only: Submit booking request
router.post('/bookings', verifyJWT, verifyRole('customer'), async (req, res, next) => {
  try {
    const { errors, data } = validateBookingInput(req.body || {});
    if (errors.length > 0) {
      return res.status(400).json({ message: errors[0], errors });
    }

    if (!isValidObjectId(data.serviceId)) {
      return res.status(400).json({ message: 'Invalid service ID format.' });
    }

    const db = await connectDB();
    const { services, bookings } = getCollections(db);

    const service = await services.findOne({ _id: new ObjectId(data.serviceId) });
    if (!service) {
      return res.status(404).json({ message: 'Wedding service not found.' });
    }

    if (service.status !== SERVICE_STATUS.APPROVED) {
      return res.status(400).json({
        message: 'Only approved and active services are available for booking.',
      });
    }

    // Defensive self-booking protection
    if (toIdString(service.vendorId) === req.user.id) {
      return res.status(403).json({
        message: 'You cannot book your own service.',
      });
    }

    // Prevent duplicate active booking requests for the same service and event date
    const duplicate = await bookings.findOne({
      serviceId: toIdString(service._id),
      eventDate: data.eventDate,
      status: { $in: [BOOKING_STATUS.PENDING, BOOKING_STATUS.ACCEPTED] },
    });

    if (duplicate) {
      return res.status(409).json({
        message:
          duplicate.customerId === req.user.id
            ? 'You already have an active booking request for this service on that date.'
            : 'This service already has an active booking request for the selected date. Please choose another date.',
        code: 'DUPLICATE_BOOKING',
      });
    }

    const newBooking = {
      serviceId: toIdString(service._id),
      vendorId: toIdString(service.vendorId),
      customerId: req.user.id,
      eventDate: data.eventDate,
      eventLocation: data.eventLocation,
      message: data.message,
      status: BOOKING_STATUS.PENDING,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const result = await bookings.insertOne(newBooking);
    return res.status(201).json({
      message: 'Booking request submitted successfully! The vendor will review it shortly.',
      booking: {
        ...newBooking,
        _id: toIdString(result.insertedId),
      },
    });
  } catch (err) {
    return next(err);
  }
});

// Customer only: Get own bookings
router.get('/bookings/my', verifyJWT, verifyRole('customer'), async (req, res, next) => {
  try {
    const db = await connectDB();
    const { bookings } = getCollections(db);

    const filter = { customerId: req.user.id };
    if (req.query.status && Object.values(BOOKING_STATUS).includes(req.query.status)) {
      filter.status = req.query.status;
    }

    const docs = await bookings.find(filter).sort({ createdAt: -1 }).toArray();
    const populated = await populateCustomerBookings(db, docs);

    return res.json({ bookings: populated });
  } catch (err) {
    return next(err);
  }
});

// Customer only: Cancel own pending booking request
router.patch('/bookings/:id/cancel', verifyJWT, verifyRole('customer'), async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ message: 'Invalid booking ID format.' });
    }

    const db = await connectDB();
    const { bookings } = getCollections(db);

    const booking = await bookings.findOne({ _id: new ObjectId(id) });
    if (!booking) {
      return res.status(404).json({ message: 'Booking request not found.' });
    }

    if (toIdString(booking.customerId) !== req.user.id) {
      return res.status(403).json({
        message: 'Forbidden: you can only cancel your own bookings.',
        code: 'FORBIDDEN',
      });
    }

    if (booking.status !== BOOKING_STATUS.PENDING) {
      return res.status(400).json({
        message: `Cannot cancel a booking that is already ${booking.status}.`,
        code: 'INVALID_STATUS_TRANSITION',
      });
    }

    await bookings.updateOne(
      { _id: booking._id, status: BOOKING_STATUS.PENDING },
      { $set: { status: BOOKING_STATUS.CANCELLED, updatedAt: new Date() } }
    );

    const updated = await bookings.findOne({ _id: booking._id });
    return res.json({
      message: 'Booking request cancelled.',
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
