const SERVICE_CATEGORIES = [
  {
    name: 'Photography & Videography',
    slug: 'photography-videography',
    description: 'Timeless wedding photography, cinematic films, drone coverage, and editorial portraits.',
    image: 'https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&q=80&w=900',
  },
  {
    name: 'Wedding Venues',
    slug: 'wedding-venues',
    description: 'Grand ballrooms, garden estates, heritage courtyards, and luxury destination venues.',
    image: 'https://images.unsplash.com/photo-1519167758481-83f550bb49b3?auto=format&fit=crop&q=80&w=900',
  },
  {
    name: 'Decoration & Florist',
    slug: 'decoration-florist',
    description: 'Bespoke floral arches, mandap & stage design, candlelight tablescapes, and ambient lighting.',
    image: 'https://images.unsplash.com/photo-1522673607200-164d1b6ce486?auto=format&fit=crop&q=80&w=900',
  },
  {
    name: 'Catering Services',
    slug: 'catering-services',
    description: 'Curated multi-course banquets, live culinary stations, artisanal desserts, and wedding cakes.',
    image: 'https://images.unsplash.com/photo-1555244162-803834f70033?auto=format&fit=crop&q=80&w=900',
  },
  {
    name: 'Makeup & Styling',
    slug: 'makeup-styling',
    description: 'Bridal makeup artistry, hair styling, henna design, and complete wedding-day glam teams.',
    image: 'https://images.unsplash.com/photo-1487412947147-5cebf100ffc2?auto=format&fit=crop&q=80&w=900',
  },
  {
    name: 'Wedding Fashion',
    slug: 'wedding-fashion',
    description: 'Couture bridal gowns, traditional lehengas, bespoke sherwanis, suits, and bridal accessories.',
    image: 'https://images.unsplash.com/photo-1594552072238-b8a33785b261?auto=format&fit=crop&q=80&w=900',
  },
];

const CATEGORY_NAMES = SERVICE_CATEGORIES.map((c) => c.name);

const ROLES = {
  ADMIN: 'admin',
  VENDOR: 'vendor',
  CUSTOMER: 'customer',
};

const SERVICE_STATUS = {
  PENDING: 'pending',
  APPROVED: 'approved',
  REJECTED: 'rejected',
  INACTIVE: 'inactive',
};

const BOOKING_STATUS = {
  PENDING: 'pending',
  ACCEPTED: 'accepted',
  REJECTED: 'rejected',
  CANCELLED: 'cancelled',
};

const TRANSACTION_STATUS = {
  PENDING: 'pending',
  PAID: 'paid',
  FAILED: 'failed',
  CANCELLED: 'cancelled',
  EXPIRED: 'expired',
};

const FREE_PLAN_MAX_SERVICES = 3;

const SUBSCRIPTION_PLANS = {
  monthly: {
    id: 'monthly',
    name: 'Premium Monthly',
    amountCents: 2900,
    amountDisplay: 29,
    currency: 'usd',
    interval: 'month',
    durationDays: 30,
  },
  yearly: {
    id: 'yearly',
    name: 'Premium Yearly',
    amountCents: 24900,
    amountDisplay: 249,
    currency: 'usd',
    interval: 'year',
    durationDays: 365,
  },
};

module.exports = {
  SERVICE_CATEGORIES,
  CATEGORY_NAMES,
  ROLES,
  SERVICE_STATUS,
  BOOKING_STATUS,
  TRANSACTION_STATUS,
  FREE_PLAN_MAX_SERVICES,
  SUBSCRIPTION_PLANS,
};
