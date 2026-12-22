const { CATEGORY_NAMES } = require('../config/constants');
const { normalizeUrlList } = require('./helpers');

function validateServiceInput(body, { isUpdate = false } = {}) {
  const errors = [];
  const data = {};

  if (!isUpdate || body.serviceName !== undefined) {
    const name = typeof body.serviceName === 'string' ? body.serviceName.trim() : '';
    if (!name || name.length < 3 || name.length > 120) {
      errors.push('Service name must be between 3 and 120 characters.');
    } else {
      data.serviceName = name;
    }
  }

  if (!isUpdate || body.category !== undefined) {
    const category = typeof body.category === 'string' ? body.category.trim() : '';
    if (!CATEGORY_NAMES.includes(category)) {
      errors.push(`Category must be one of: ${CATEGORY_NAMES.join(', ')}`);
    } else {
      data.category = category;
    }
  }

  if (!isUpdate || body.description !== undefined) {
    const desc = typeof body.description === 'string' ? body.description.trim() : '';
    if (!desc || desc.length < 20 || desc.length > 3000) {
      errors.push('Description must be between 20 and 3000 characters.');
    } else {
      data.description = desc;
    }
  }

  if (!isUpdate || body.price !== undefined) {
    const price = Number(body.price);
    if (!Number.isFinite(price) || price <= 0 || price > 1000000) {
      errors.push('Price must be a valid positive number.');
    } else {
      data.price = Math.round(price * 100) / 100;
    }
  }

  if (!isUpdate || body.location !== undefined) {
    const loc = typeof body.location === 'string' ? body.location.trim() : '';
    if (!loc || loc.length < 2 || loc.length > 120) {
      errors.push('Location must be between 2 and 120 characters.');
    } else {
      data.location = loc;
    }
  }

  if (!isUpdate || body.images !== undefined) {
    const imgs = normalizeUrlList(body.images);
    if (imgs.length === 0) {
      errors.push('At least one valid service image URL is required.');
    } else {
      data.images = imgs;
    }
  }

  return { errors, data };
}

function validateBookingInput(body) {
  const errors = [];
  const serviceId = typeof body.serviceId === 'string' ? body.serviceId.trim() : '';
  const eventDate = typeof body.eventDate === 'string' ? body.eventDate.trim() : '';
  const eventLocation = typeof body.eventLocation === 'string' ? body.eventLocation.trim() : '';
  const message = typeof body.message === 'string' ? body.message.trim() : '';

  if (!serviceId) errors.push('Service ID is required.');

  if (!eventDate || !/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) {
    errors.push('Event date must be in YYYY-MM-DD format.');
  } else {
    const selected = new Date(`${eventDate}T00:00:00Z`);
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    if (Number.isNaN(selected.getTime())) {
      errors.push('Event date is invalid.');
    } else if (selected < today) {
      errors.push('Event date cannot be in the past.');
    }
  }

  if (!eventLocation || eventLocation.length < 3 || eventLocation.length > 180) {
    errors.push('Event location must be between 3 and 180 characters.');
  }

  if (message.length > 1000) {
    errors.push('Additional message must be under 1000 characters.');
  }

  return {
    errors,
    data: { serviceId, eventDate, eventLocation, message },
  };
}

function validateProfileUpdate(body) {
  const allowed = {};
  const errors = [];

  if (body.name !== undefined) {
    const name = String(body.name).trim();
    if (name.length < 2 || name.length > 80) {
      errors.push('Name must be between 2 and 80 characters.');
    } else {
      allowed.name = name;
    }
  }

  if (body.image !== undefined) {
    const image = String(body.image).trim();
    if (image && !image.startsWith('http://') && !image.startsWith('https://')) {
      errors.push('Profile image must be a valid HTTP(S) URL.');
    } else {
      allowed.image = image;
    }
  }

  if (body.businessName !== undefined) {
    const businessName = String(body.businessName).trim();
    if (businessName.length > 120) {
      errors.push('Business name must be under 120 characters.');
    } else {
      allowed.businessName = businessName;
    }
  }

  if (body.phone !== undefined) {
    const phone = String(body.phone).trim();
    if (phone.length > 30) {
      errors.push('Phone number is too long.');
    } else {
      allowed.phone = phone;
    }
  }

  if (body.location !== undefined) {
    const location = String(body.location).trim();
    if (location.length > 120) {
      errors.push('Location must be under 120 characters.');
    } else {
      allowed.location = location;
    }
  }

  if (body.bio !== undefined) {
    const bio = String(body.bio).trim();
    if (bio.length > 600) {
      errors.push('Bio must be under 600 characters.');
    } else {
      allowed.bio = bio;
    }
  }

  return { errors, data: allowed };
}

module.exports = {
  validateServiceInput,
  validateBookingInput,
  validateProfileUpdate,
};
