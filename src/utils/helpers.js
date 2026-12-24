const { ObjectId } = require('mongodb');

function escapeRegex(input = '') {
  return String(input).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isValidObjectId(id) {
  return typeof id === 'string' && ObjectId.isValid(id) && String(new ObjectId(id)) === id;
}

function toIdString(id) {
  if (!id) return null;
  return typeof id === 'string' ? id : id.toString();
}

function buildIdQuery(id) {
  if (isValidObjectId(id)) {
    return { $or: [{ _id: new ObjectId(id) }, { _id: id }] };
  }
  return { _id: id };
}

function getEffectivePlan(user) {
  if (!user) return 'free';
  if (user.subscriptionPlan !== 'premium') return 'free';
  if (!user.subscriptionExpiresAt) return 'premium';
  const exp = new Date(user.subscriptionExpiresAt).getTime();
  if (Number.isNaN(exp) || exp < Date.now()) {
    return 'free';
  }
  return 'premium';
}

function isPremiumVendor(user) {
  return getEffectivePlan(user) === 'premium';
}

function sanitizeUser(user, options = {}) {
  if (!user) return null;
  const effectivePlan = getEffectivePlan(user);
  const base = {
    id: toIdString(user._id || user.id),
    name: user.name || '',
    image: user.image || '',
    role: user.role || 'customer',
    isBlocked: Boolean(user.isBlocked),
    businessName: user.businessName || '',
    location: user.location || '',
    bio: user.bio || '',
    subscriptionPlan: effectivePlan,
    subscriptionExpiresAt:
      effectivePlan === 'premium' ? user.subscriptionExpiresAt || null : null,
    createdAt: user.createdAt || null,
  };
  if (options.includePrivate) {
    base.email = user.email || '';
    base.phone = user.phone || '';
    base.emailVerified = Boolean(user.emailVerified);
    base.updatedAt = user.updatedAt || null;
  }
  return base;
}

function sanitizeVendorPublic(user) {
  if (!user) return null;
  return {
    id: toIdString(user._id || user.id),
    name: user.name || 'WedPlan Vendor',
    businessName: user.businessName || user.name || 'WedPlan Vendor',
    image: user.image || '',
    location: user.location || '',
    bio: user.bio || '',
    subscriptionPlan: getEffectivePlan(user),
  };
}

function normalizeUrlList(images) {
  if (!Array.isArray(images)) return [];
  return images
    .map((u) => (typeof u === 'string' ? u.trim() : ''))
    .filter((u) => u && (u.startsWith('http://') || u.startsWith('https://')))
    .slice(0, 8);
}

async function findUserByAnyId(usersCol, id) {
  if (!id) return null;
  const strId = toIdString(id);
  if (isValidObjectId(strId)) {
    const byObjId = await usersCol.findOne({ _id: new ObjectId(strId) });
    if (byObjId) return byObjId;
  }
  return usersCol.findOne({ $or: [{ _id: strId }, { id: strId }] });
}

module.exports = {
  escapeRegex,
  isValidObjectId,
  toIdString,
  buildIdQuery,
  getEffectivePlan,
  isPremiumVendor,
  sanitizeUser,
  sanitizeVendorPublic,
  normalizeUrlList,
  findUserByAnyId,
};
