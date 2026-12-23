const express = require('express');
const { ObjectId } = require('mongodb');
const { connectDB, getCollections } = require('../config/db');
const {
  SERVICE_CATEGORIES,
  SERVICE_STATUS,
  FREE_PLAN_MAX_SERVICES,
} = require('../config/constants');
const { verifyJWT, verifyRole, optionalAuth } = require('../middleware/auth');
const { validateServiceInput } = require('../utils/validators');
const {
  escapeRegex,
  isValidObjectId,
  toIdString,
  isPremiumVendor,
  sanitizeVendorPublic,
  findUserByAnyId,
} = require('../utils/helpers');

const router = express.Router();

// Attach public vendor info to a list of service documents
async function attachVendors(usersCol, servicesList) {
  const uniqueIds = [...new Set(servicesList.map((s) => toIdString(s.vendorId)).filter(Boolean))];
  if (uniqueIds.length === 0) return servicesList;

  const queries = [];
  for (const id of uniqueIds) {
    queries.push({ _id: id }, { id });
    if (isValidObjectId(id)) {
      queries.push({ _id: new ObjectId(id) });
    }
  }

  const vendors = await usersCol.find({ $or: queries }).toArray();
  const vendorMap = new Map();
  for (const v of vendors) {
    vendorMap.set(toIdString(v._id), sanitizeVendorPublic(v));
    if (v.id) vendorMap.set(toIdString(v.id), sanitizeVendorPublic(v));
  }

  return servicesList.map((service) => ({
    ...service,
    _id: toIdString(service._id),
    vendorId: toIdString(service.vendorId),
    vendor: vendorMap.get(toIdString(service.vendorId)) || {
      id: toIdString(service.vendorId),
      name: 'WedPlan Vendor',
      businessName: 'WedPlan Vendor',
      image: '',
      location: service.location || '',
      subscriptionPlan: 'free',
    },
  }));
}

// Public: 6 Wedding Service Categories with active approved counts
router.get('/categories', async (_req, res, next) => {
  try {
    const db = await connectDB();
    const { services } = getCollections(db);

    const agg = await services
      .aggregate([
        { $match: { status: SERVICE_STATUS.APPROVED } },
        { $group: { _id: '$category', count: { $sum: 1 } } },
      ])
      .toArray();

    const countMap = new Map(agg.map((item) => [item._id, item.count]));
    const categories = SERVICE_CATEGORIES.map((cat) => ({
      ...cat,
      count: countMap.get(cat.name) || 0,
    }));

    return res.json({ categories });
  } catch (err) {
    return next(err);
  }
});

// Public: Browse approved & active wedding services with search, filter, sort, pagination
router.get('/services', async (req, res, next) => {
  try {
    const db = await connectDB();
    const { services, users } = getCollections(db);

    const {
      search = '',
      category = '',
      location = '',
      minPrice,
      maxPrice,
      sort = 'newest',
      featured,
      page = '1',
      limit = '24',
    } = req.query;

    const filter = { status: SERVICE_STATUS.APPROVED };

    if (category && category !== 'all') {
      filter.category = String(category).trim();
    }

    if (location && location !== 'all') {
      filter.location = { $regex: escapeRegex(String(location).trim()), $options: 'i' };
    }

    if (minPrice !== undefined && minPrice !== '' && Number.isFinite(Number(minPrice))) {
      filter.price = { ...(filter.price || {}), $gte: Number(minPrice) };
    }
    if (maxPrice !== undefined && maxPrice !== '' && Number.isFinite(Number(maxPrice))) {
      filter.price = { ...(filter.price || {}), $lte: Number(maxPrice) };
    }

    if (search && String(search).trim()) {
      const rx = { $regex: escapeRegex(String(search).trim()), $options: 'i' };
      const matchingVendors = await users
        .find({
          role: 'vendor',
          $or: [{ name: rx }, { businessName: rx }],
        })
        .project({ _id: 1, id: 1 })
        .toArray();

      const vendorIds = [];
      for (const v of matchingVendors) {
        vendorIds.push(toIdString(v._id));
        if (v.id) vendorIds.push(toIdString(v.id));
      }

      const orClause = [
        { serviceName: rx },
        { description: rx },
        { category: rx },
        { location: rx },
      ];
      if (vendorIds.length > 0) {
        orClause.push({ vendorId: { $in: vendorIds } });
      }
      filter.$or = orClause;
    }

    let sortStage = { createdAt: -1 };
    if (sort === 'price_asc') sortStage = { price: 1, createdAt: -1 };
    else if (sort === 'price_desc') sortStage = { price: -1, createdAt: -1 };
    else if (sort === 'oldest') sortStage = { createdAt: 1 };

    const safePage = Math.max(1, parseInt(page, 10) || 1);
    const safeLimit = featured === 'true' ? Math.min(12, Math.max(6, parseInt(limit, 10) || 6)) : Math.min(50, Math.max(1, parseInt(limit, 10) || 24));
    const skip = featured === 'true' ? 0 : (safePage - 1) * safeLimit;

    const [docs, total, locationAgg] = await Promise.all([
      services.find(filter).sort(sortStage).skip(skip).limit(safeLimit).toArray(),
      services.countDocuments(filter),
      services
        .aggregate([
          { $match: { status: SERVICE_STATUS.APPROVED } },
          { $group: { _id: '$location' } },
          { $sort: { _id: 1 } },
        ])
        .toArray(),
    ]);
    const distinctLocations = locationAgg.map((item) => item._id).filter(Boolean);

    const enriched = await attachVendors(users, docs);

    return res.json({
      services: enriched,
      locations: distinctLocations.filter(Boolean).sort((a, b) => a.localeCompare(b)),
      pagination: {
        total,
        page: safePage,
        limit: safeLimit,
        totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      },
    });
  } catch (err) {
    return next(err);
  }
});

// Public / Auth-aware: Single service details
router.get('/services/:id', optionalAuth, async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ message: 'Invalid service ID format.', code: 'INVALID_ID' });
    }

    const db = await connectDB();
    const { services, users } = getCollections(db);

    const service = await services.findOne({ _id: new ObjectId(id) });
    if (!service) {
      return res.status(404).json({ message: 'Wedding service not found.', code: 'NOT_FOUND' });
    }

    const isOwner = req.user && toIdString(service.vendorId) === req.user.id;
    const isAdmin = req.user && req.user.role === 'admin';

    if (service.status !== SERVICE_STATUS.APPROVED && !isOwner && !isAdmin) {
      return res.status(404).json({
        message: 'This service is currently unavailable.',
        code: 'SERVICE_UNAVAILABLE',
      });
    }

    const vendor = await findUserByAnyId(users, service.vendorId);
    const enriched = {
      ...service,
      _id: toIdString(service._id),
      vendorId: toIdString(service.vendorId),
      vendor: sanitizeVendorPublic(vendor) || {
        id: toIdString(service.vendorId),
        name: 'WedPlan Vendor',
        businessName: 'WedPlan Vendor',
        image: '',
        location: service.location || '',
        subscriptionPlan: 'free',
      },
    };

    return res.json({ service: enriched });
  } catch (err) {
    return next(err);
  }
});

// Vendor only: Add a new wedding service (default status: pending)
router.post('/services', verifyJWT, verifyRole('vendor'), async (req, res, next) => {
  try {
    const { errors, data } = validateServiceInput(req.body || {});
    if (errors.length > 0) {
      return res.status(400).json({ message: errors[0], errors });
    }

    const db = await connectDB();
    const { services } = getCollections(db);

    const premium = isPremiumVendor(req.user.raw);
    if (!premium) {
      // Count approved + pending services against Free Plan 3-service cap
      const countedServices = await services.countDocuments({
        vendorId: req.user.id,
        status: { $in: [SERVICE_STATUS.APPROVED, SERVICE_STATUS.PENDING] },
      });
      if (countedServices >= FREE_PLAN_MAX_SERVICES) {
        return res.status(403).json({
          message: `Free plan vendors can have up to ${FREE_PLAN_MAX_SERVICES} active/pending services. Upgrade to Premium for unlimited listings.`,
          code: 'UPGRADE_REQUIRED',
          limit: FREE_PLAN_MAX_SERVICES,
          currentCount: countedServices,
        });
      }
    }

    const newService = {
      vendorId: req.user.id,
      ...data,
      status: SERVICE_STATUS.PENDING,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const result = await services.insertOne(newService);
    return res.status(201).json({
      message: 'Service submitted successfully and is awaiting admin approval.',
      service: {
        ...newService,
        _id: toIdString(result.insertedId),
      },
    });
  } catch (err) {
    return next(err);
  }
});

// Vendor only: Update own service or toggle availability
router.patch('/services/:id', verifyJWT, verifyRole('vendor'), async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ message: 'Invalid service ID format.' });
    }

    const db = await connectDB();
    const { services } = getCollections(db);

    const existing = await services.findOne({ _id: new ObjectId(id) });
    if (!existing) {
      return res.status(404).json({ message: 'Service not found.' });
    }

    if (toIdString(existing.vendorId) !== req.user.id) {
      return res.status(403).json({
        message: 'Forbidden: you can only modify your own services.',
        code: 'FORBIDDEN',
      });
    }

    const { errors, data } = validateServiceInput(req.body || {}, { isUpdate: true });
    if (errors.length > 0) {
      return res.status(400).json({ message: errors[0], errors });
    }

    // Optional availability toggle by vendor: approved <-> inactive only
    if (req.body.status !== undefined) {
      const requestedStatus = String(req.body.status).trim();
      if (requestedStatus === SERVICE_STATUS.INACTIVE) {
        if (existing.status === SERVICE_STATUS.REJECTED) {
          return res.status(400).json({ message: 'Rejected services cannot be toggled.' });
        }
        data.status = SERVICE_STATUS.INACTIVE;
      } else if (requestedStatus === SERVICE_STATUS.APPROVED) {
        if (existing.status !== SERVICE_STATUS.INACTIVE) {
          return res.status(400).json({
            message: 'Only previously approved services paused as inactive can be reactivated directly. Pending or rejected services require admin approval.',
          });
        }
        const premium = isPremiumVendor(req.user.raw);
        if (!premium) {
          const activeCount = await services.countDocuments({
            vendorId: req.user.id,
            status: SERVICE_STATUS.APPROVED,
          });
          if (activeCount >= FREE_PLAN_MAX_SERVICES) {
            return res.status(403).json({
              message: `Free plan allows up to ${FREE_PLAN_MAX_SERVICES} active services. Upgrade to Premium to activate more.`,
              code: 'UPGRADE_REQUIRED',
            });
          }
        }
        data.status = SERVICE_STATUS.APPROVED;
      } else if (requestedStatus === SERVICE_STATUS.PENDING && existing.status === SERVICE_STATUS.REJECTED) {
        // Allow vendor to resubmit a rejected service for review
        data.status = SERVICE_STATUS.PENDING;
      } else {
        return res.status(403).json({
          message: 'Vendors cannot directly approve or reject services.',
        });
      }
    }

    if (Object.keys(data).length === 0) {
      return res.status(400).json({ message: 'No valid fields provided for update.' });
    }

    data.updatedAt = new Date();
    await services.updateOne({ _id: existing._id }, { $set: data });
    const updated = await services.findOne({ _id: existing._id });

    return res.json({
      message: 'Service updated successfully.',
      service: {
        ...updated,
        _id: toIdString(updated._id),
      },
    });
  } catch (err) {
    return next(err);
  }
});

// Vendor only: Delete own service
router.delete('/services/:id', verifyJWT, verifyRole('vendor'), async (req, res, next) => {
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

    if (toIdString(existing.vendorId) !== req.user.id) {
      return res.status(403).json({
        message: 'Forbidden: you can only delete your own services.',
        code: 'FORBIDDEN',
      });
    }

    await services.deleteOne({ _id: existing._id });
    // Cancel pending bookings tied to the removed service
    await bookings.updateMany(
      { serviceId: id, status: 'pending' },
      { $set: { status: 'cancelled', updatedAt: new Date() } }
    );

    return res.json({ message: 'Service deleted successfully.' });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
module.exports.attachVendors = attachVendors;
