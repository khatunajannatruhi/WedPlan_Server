const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const { connectDB, isConfiguredUri } = require('./config/db');
const { isStripeConfigured } = require('./config/stripe');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');

const authRoutes = require('./routes/auth.routes');
const usersRoutes = require('./routes/users.routes');
const uploadRoutes = require('./routes/upload.routes');
const servicesRoutes = require('./routes/services.routes');
const vendorRoutes = require('./routes/vendor.routes');
const bookingsRoutes = require('./routes/bookings.routes');
const paymentRoutes = require('./routes/payment.routes');
const adminRoutes = require('./routes/admin.routes');

const app = express();

// Trust Vercel / reverse proxy headers
app.set('trust proxy', 1);

// ============ CORS ============
const configuredClient = process.env.CLIENT_URL ? process.env.CLIENT_URL.replace(/\/+$/, '') : null;
const allowedOrigins = new Set(
  [
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    configuredClient,
  ].filter(Boolean)
);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      const clean = origin.replace(/\/+$/, '');
      if (
        allowedOrigins.has(clean) ||
        /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(clean) ||
        clean.includes('localhost')
      ) {
        return callback(null, true);
      }
      return callback(new Error(`Origin ${origin} is not allowed by CORS`));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Session-Token', 'Stripe-Signature'],
  })
);
app.options('*', cors());

// ============ Stripe Webhook (RAW BODY BEFORE express.json) ============
app.post(
  '/api/payments/webhook',
  express.raw({ type: 'application/json' }),
  paymentRoutes.stripeWebhookHandler
);

// ============ Body Parsers ============
app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true, limit: '15mb' }));
app.use(cookieParser());

// ============ Health & Root Routes ============
app.get('/', (_req, res) => {
  res.json({
    name: 'WedPlan API',
    status: 'online',
    version: '1.0.0',
    docs: '/api/health',
  });
});

app.get('/api/health', async (_req, res) => {
  const mongoConfigured = isConfiguredUri(process.env.MONGODB_URI);
  let dbConnected = false;
  let dbMessage = mongoConfigured ? 'disconnected' : 'MONGODB_URI placeholder detected';

  if (mongoConfigured) {
    try {
      const db = await connectDB();
      await db.command({ ping: 1 });
      dbConnected = true;
      dbMessage = 'connected';
    } catch (err) {
      dbMessage = err.message;
    }
  }

  res.status(dbConnected || !mongoConfigured ? 200 : 503).json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    database: {
      configured: mongoConfigured,
      connected: dbConnected,
      message: dbMessage,
    },
    integrations: {
      stripeConfigured: isStripeConfigured(),
      imgbbConfigured: Boolean(
        process.env.IMGBB_API_KEY && !process.env.IMGBB_API_KEY.includes('replace_with_your')
      ),
    },
  });
});

// ============ API Routes ============
app.use('/api', authRoutes);
app.use('/api', usersRoutes);
app.use('/api', uploadRoutes);
app.use('/api', servicesRoutes);
app.use('/api', vendorRoutes);
app.use('/api', bookingsRoutes);
app.use('/api', paymentRoutes);
app.use('/api', adminRoutes);

// ============ Error Handling ============
app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
