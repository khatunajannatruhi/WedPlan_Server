require('dotenv').config();
const crypto = require('crypto');
const { ObjectId } = require('mongodb');
const { connectDB, getCollections, closeDB } = require('../src/config/db');
const { SERVICE_STATUS } = require('../src/config/constants');

/**
 * Hash password matching Better Auth's default scrypt format: `${saltHex}:${derivedKeyHex}`
 * Parameters: N=16384, r=16, p=1, keylen=64, maxmem=128*N*r*2
 */
function hashPasswordForBetterAuth(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const key = crypto.scryptSync(password.normalize('NFKC'), salt, 64, {
    N: 16384,
    r: 16,
    p: 1,
    maxmem: 128 * 16384 * 16 * 2,
  });
  return `${salt}:${key.toString('hex')}`;
}

const SAMPLE_VENDORS = [
  {
    name: 'Aurelia Vance',
    businessName: 'Aurelia Lens Studio',
    email: 'aurelia@wedplan-vendors.com',
    role: 'vendor',
    image: 'https://images.unsplash.com/photo-1580489944761-15a19d654956?auto=format&fit=crop&q=80&w=400',
    location: 'Dhaka',
    bio: 'Fine-art editorial wedding photographers capturing timeless love stories across South Asia.',
    subscriptionPlan: 'premium',
    subscriptionExpiresAt: new Date(Date.now() + 180 * 24 * 60 * 60 * 1000),
  },
  {
    name: 'Tariq Rahman',
    businessName: 'The Ivory Courtyard',
    email: 'ivory@wedplan-vendors.com',
    role: 'vendor',
    image: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&q=80&w=400',
    location: 'Sylhet',
    bio: 'Heritage estates, lush garden pavilions, and candlelit glasshouse venues for grand celebrations.',
    subscriptionPlan: 'premium',
    subscriptionExpiresAt: new Date(Date.now() + 180 * 24 * 60 * 60 * 1000),
  },
  {
    name: 'Nadia Karim',
    businessName: 'Petal & Stem Atelier',
    email: 'petal@wedplan-vendors.com',
    role: 'vendor',
    image: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&q=80&w=400',
    location: 'Chattogram',
    bio: 'Architectural floral installations, romantic stage draping, and bespoke tablescape curation.',
    subscriptionPlan: 'free',
    subscriptionExpiresAt: null,
  },
  {
    name: 'Chef Farhan Ahmed',
    businessName: 'Saffron Feast Catering',
    email: 'saffron@wedplan-vendors.com',
    role: 'vendor',
    image: 'https://images.unsplash.com/photo-1560250097-0b93528c311a?auto=format&fit=crop&q=80&w=400',
    location: 'Dhaka',
    bio: 'Royal multi-course wedding banquets blending traditional heritage flavors with modern plating.',
    subscriptionPlan: 'premium',
    subscriptionExpiresAt: new Date(Date.now() + 180 * 24 * 60 * 60 * 1000),
  },
  {
    name: 'Zara Chowdhury',
    businessName: 'Lumière Bridal Artistry',
    email: 'lumiere@wedplan-vendors.com',
    role: 'vendor',
    image: 'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&q=80&w=400',
    location: 'Dhaka',
    bio: 'Luxury luminous bridal makeup, hair sculpting, and full wedding party styling.',
    subscriptionPlan: 'free',
    subscriptionExpiresAt: null,
  },
  {
    name: 'Mehedi Hasan',
    businessName: 'Zari & Silk Couture',
    email: 'zari@wedplan-vendors.com',
    role: 'vendor',
    image: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&q=80&w=400',
    location: 'Rajshahi',
    bio: 'Handcrafted bridal lehengas, ivory gowns, and tailored silk sherwanis made to measure.',
    subscriptionPlan: 'free',
    subscriptionExpiresAt: null,
  },
];

const SAMPLE_SERVICES = [
  {
    vendorEmail: 'aurelia@wedplan-vendors.com',
    serviceName: 'Editorial Wedding Photography & Cinema Suite',
    category: 'Photography & Videography',
    description:
      'Full-day coverage with two lead fine-art photographers and two cinematographers. Includes pre-wedding editorial shoot, aerial drone highlights, curated heirloom album, and private high-resolution online gallery delivered within 21 days.',
    price: 2200,
    location: 'Dhaka',
    images: [
      'https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&q=80&w=1200',
      'https://images.unsplash.com/photo-1511285560929-80b456fea0bc?auto=format&fit=crop&q=80&w=1200',
      'https://images.unsplash.com/photo-1520854221256-17451cc331bf?auto=format&fit=crop&q=80&w=1200',
    ],
  },
  {
    vendorEmail: 'ivory@wedplan-vendors.com',
    serviceName: 'The Ivory Garden Pavilion & Grand Ballroom',
    category: 'Wedding Venues',
    description:
      'Host up to 450 guests amidst manicured botanical lawns and a soaring chandelier ballroom. Package includes exclusive full-day venue access, bridal suite preparation lounge, valet parking, ambient architectural lighting, and on-site event coordination.',
    price: 5800,
    location: 'Sylhet',
    images: [
      'https://images.unsplash.com/photo-1519167758481-83f550bb49b3?auto=format&fit=crop&q=80&w=1200',
      'https://images.unsplash.com/photo-1464366400600-7168b8af9bc3?auto=format&fit=crop&q=80&w=1200',
      'https://images.unsplash.com/photo-1507504031003-b417219a0fde?auto=format&fit=crop&q=80&w=1200',
    ],
  },
  {
    vendorEmail: 'petal@wedplan-vendors.com',
    serviceName: 'Candlelit Floral Arch & Luxury Stage Design',
    category: 'Decoration & Florist',
    description:
      'Transform your venue with custom ivory rose and eucalyptus floral arches, layered silk draping, crystal candelabras, bespoke table centerpieces, and warm fairy-light canopy styling tailored to your wedding color palette.',
    price: 1850,
    location: 'Chattogram',
    images: [
      'https://images.unsplash.com/photo-1522673607200-164d1b6ce486?auto=format&fit=crop&q=80&w=1200',
      'https://images.unsplash.com/photo-1478146896981-b80fe463b330?auto=format&fit=crop&q=80&w=1200',
      'https://images.unsplash.com/photo-1519225421980-715cb0215aed?auto=format&fit=crop&q=80&w=1200',
    ],
  },
  {
    vendorEmail: 'saffron@wedplan-vendors.com',
    serviceName: 'Royal Heritage Banquet & Live Stations',
    category: 'Catering Services',
    description:
      'An unforgettable culinary celebration for up to 200 guests featuring signature saffron biryani, artisan appetizer bars, live grill stations, curated mocktail lounge, and a bespoke three-tier floral buttercream wedding cake.',
    price: 3400,
    location: 'Dhaka',
    images: [
      'https://images.unsplash.com/photo-1555244162-803834f70033?auto=format&fit=crop&q=80&w=1200',
      'https://images.unsplash.com/photo-1530103862676-de8c9debad1d?auto=format&fit=crop&q=80&w=1200',
      'https://images.unsplash.com/photo-1464349095431-e9a21285b5f3?auto=format&fit=crop&q=80&w=1200',
    ],
  },
  {
    vendorEmail: 'lumiere@wedplan-vendors.com',
    serviceName: 'Signature Bridal Makeover & Styling Package',
    category: 'Makeup & Styling',
    description:
      'Complete radiant bridal beauty experience including skin prep consultation, trial session, long-wear HD bridal makeup, intricate hair styling, dupatta/veil draping, and touch-up kit for the entire ceremony.',
    price: 680,
    location: 'Dhaka',
    images: [
      'https://images.unsplash.com/photo-1487412947147-5cebf100ffc2?auto=format&fit=crop&q=80&w=1200',
      'https://images.unsplash.com/photo-1522337360788-8b13dee7a37e?auto=format&fit=crop&q=80&w=1200',
      'https://images.unsplash.com/photo-1516975080664-ed2fc6a32937?auto=format&fit=crop&q=80&w=1200',
    ],
  },
  {
    vendorEmail: 'zari@wedplan-vendors.com',
    serviceName: 'Bespoke Bridal Lehenga & Groom Sherwani Duo',
    category: 'Wedding Fashion',
    description:
      'Custom hand-embroidered couture wedding ensembles crafted from pure raw silk and organza. Includes private measurement fittings, matching veil and shawl styling, and complimentary final alterations.',
    price: 1500,
    location: 'Rajshahi',
    images: [
      'https://images.unsplash.com/photo-1594552072238-b8a33785b261?auto=format&fit=crop&q=80&w=1200',
      'https://images.unsplash.com/photo-1591604466107-ec97de577aff?auto=format&fit=crop&q=80&w=1200',
      'https://images.unsplash.com/photo-1583939003579-730e3918a45a?auto=format&fit=crop&q=80&w=1200',
    ],
  },
  {
    vendorEmail: 'aurelia@wedplan-vendors.com',
    serviceName: 'Intimate Elopement & Pre-Wedding Portrait Session',
    category: 'Photography & Videography',
    description:
      'A curated 4-hour golden-hour photography experience designed for engaged couples and intimate ceremonies. Includes styling guidance, two scenic locations, and 120 hand-edited editorial photographs.',
    price: 920,
    location: 'Cox\'s Bazar',
    images: [
      'https://images.unsplash.com/photo-1529636798458-92182e662485?auto=format&fit=crop&q=80&w=1200',
      'https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&q=80&w=1200',
    ],
  },
  {
    vendorEmail: 'ivory@wedplan-vendors.com',
    serviceName: 'Rooftop Twilight Reception Hall',
    category: 'Wedding Venues',
    description:
      'Panoramic skyline rooftop venue dressed with soft warm bistro lighting, minimalist lounge seating, acoustic sound system, and covered glass dining terrace perfect for 180 guests.',
    price: 3900,
    location: 'Dhaka',
    images: [
      'https://images.unsplash.com/photo-1469371670807-013ccf25f16a?auto=format&fit=crop&q=80&w=1200',
      'https://images.unsplash.com/photo-1519167758481-83f550bb49b3?auto=format&fit=crop&q=80&w=1200',
    ],
  },
];

async function upsertUserWithPassword(db, userData, password) {
  const { users, accounts } = getCollections(db);
  const email = userData.email.toLowerCase();
  let existing = await users.findOne({ email });
  const now = new Date();

  if (!existing) {
    const newId = new ObjectId();
    const doc = {
      _id: newId,
      name: userData.name,
      email,
      emailVerified: true,
      image: userData.image || '',
      role: userData.role,
      isBlocked: false,
      businessName: userData.businessName || '',
      location: userData.location || '',
      bio: userData.bio || '',
      subscriptionPlan: userData.subscriptionPlan || 'free',
      subscriptionExpiresAt: userData.subscriptionExpiresAt || null,
      createdAt: now,
      updatedAt: now,
    };
    await users.insertOne(doc);
    existing = doc;
  }

  const userIdStr = existing._id.toString();
  const hasCredAccount = await accounts.findOne({
    userId: { $in: [existing._id, userIdStr] },
    providerId: 'credential',
  });

  if (!hasCredAccount && password) {
    await accounts.insertOne({
      _id: new ObjectId(),
      accountId: userIdStr,
      providerId: 'credential',
      userId: existing._id,
      password: hashPasswordForBetterAuth(password),
      createdAt: now,
      updatedAt: now,
    });
  }

  return existing;
}

async function seed() {
  const db = await connectDB();
  const { services } = getCollections(db);

  // 1. Seed secure Admin from environment variables
  const adminEmail = (process.env.ADMIN_EMAIL || 'admin@wedplan.com').toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD || 'Admin@12345';
  const adminName = process.env.ADMIN_NAME || 'WedPlan Administrator';

  await upsertUserWithPassword(
    db,
    {
      name: adminName,
      email: adminEmail,
      role: 'admin',
      image: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&q=80&w=400',
      location: 'Dhaka',
      bio: 'WedPlan platform administrator.',
    },
    adminPassword
  );
  console.log(`Admin account ready: ${adminEmail}`);

  // 2. Seed sample Vendors
  const vendorIdsByEmail = new Map();
  for (const v of SAMPLE_VENDORS) {
    const doc = await upsertUserWithPassword(db, v, 'Vendor@12345');
    vendorIdsByEmail.set(v.email.toLowerCase(), doc._id.toString());
  }
  console.log(`Seeded ${SAMPLE_VENDORS.length} vendor accounts.`);

  // 3. Seed approved Wedding Services across all 6 categories (idempotent)
  let insertedCount = 0;
  for (const svc of SAMPLE_SERVICES) {
    const exists = await services.findOne({ serviceName: svc.serviceName });
    if (!exists) {
      await services.insertOne({
        vendorId: vendorIdsByEmail.get(svc.vendorEmail.toLowerCase()),
        serviceName: svc.serviceName,
        category: svc.category,
        description: svc.description,
        price: svc.price,
        location: svc.location,
        images: svc.images,
        status: SERVICE_STATUS.APPROVED,
        createdAt: new Date(Date.now() - insertedCount * 3600 * 1000 * 24),
        updatedAt: new Date(),
      });
      insertedCount++;
    }
  }
  console.log(`Seeded ${insertedCount} new approved services (skipped existing).`);

  await closeDB();
  console.log('Seed complete!');
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
