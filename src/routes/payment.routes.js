const express = require('express');
const { connectDB, getCollections } = require('../config/db');
const { getStripe } = require('../config/stripe');
const { SUBSCRIPTION_PLANS, TRANSACTION_STATUS } = require('../config/constants');
const { verifyJWT, verifyRole } = require('../middleware/auth');
const { buildIdQuery, toIdString } = require('../utils/helpers');

const router = express.Router();

function getClientUrl() {
  return (process.env.CLIENT_URL || 'http://localhost:3000').replace(/\/+$/, '');
}

/**
 * Stripe Webhook handler — MUST be mounted with express.raw({ type: 'application/json' })
 * BEFORE express.json(). Premium access is activated ONLY here after signature verification.
 */
async function stripeWebhookHandler(req, res) {
  const stripe = getStripe();
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!stripe || !webhookSecret || webhookSecret.includes('replace_with_your')) {
    return res.status(503).json({ message: 'Stripe webhook is not configured.' });
  }

  const signature = req.headers['stripe-signature'];
  if (!signature) {
    return res.status(400).send('Missing stripe-signature header.');
  }

  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, signature, webhookSecret);
  } catch (err) {
    console.error('Stripe webhook signature verification failed:', err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  try {
    const db = await connectDB();
    const { transactions, users } = getCollections(db);

    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object;
        const vendorId = session.metadata?.vendorId;
        const planKey = session.metadata?.plan || 'monthly';
        const plan = SUBSCRIPTION_PLANS[planKey] || SUBSCRIPTION_PLANS.monthly;

        if (!vendorId) {
          console.warn('Webhook checkout.session.completed missing vendorId metadata');
          break;
        }

        const isPaid = session.payment_status === 'paid';
        const newStatus = isPaid ? TRANSACTION_STATUS.PAID : TRANSACTION_STATUS.PENDING;

        // Idempotent transaction upsert
        await transactions.updateOne(
          { stripeSessionId: session.id },
          {
            $set: {
              vendorId,
              plan: plan.id,
              amount: (session.amount_total ?? plan.amountCents) / 100,
              currency: (session.currency || plan.currency).toUpperCase(),
              stripeSubscriptionId: session.subscription ? String(session.subscription) : null,
              status: newStatus,
              updatedAt: new Date(),
            },
            $setOnInsert: {
              stripeSessionId: session.id,
              createdAt: new Date(),
            },
          },
          { upsert: true }
        );

        // Activate Premium ONLY after confirmed paid status inside verified webhook
        if (isPaid) {
          const expiresAt = new Date(Date.now() + plan.durationDays * 24 * 60 * 60 * 1000);
          await users.updateOne(buildIdQuery(vendorId), {
            $set: {
              subscriptionPlan: 'premium',
              subscriptionExpiresAt: expiresAt,
              stripeSubscriptionId: session.subscription ? String(session.subscription) : null,
              updatedAt: new Date(),
            },
          });
        }
        break;
      }

      case 'checkout.session.expired': {
        const session = event.data.object;
        await transactions.updateOne(
          { stripeSessionId: session.id, status: TRANSACTION_STATUS.PENDING },
          { $set: { status: TRANSACTION_STATUS.EXPIRED, updatedAt: new Date() } }
        );
        break;
      }

      case 'invoice.payment_failed': {
        const invoice = event.data.object;
        const subId = invoice.subscription ? String(invoice.subscription) : null;
        if (subId) {
          await transactions.updateMany(
            { stripeSubscriptionId: subId, status: TRANSACTION_STATUS.PENDING },
            { $set: { status: TRANSACTION_STATUS.FAILED, updatedAt: new Date() } }
          );
        }
        break;
      }

      case 'customer.subscription.deleted': {
        const subscription = event.data.object;
        const subId = String(subscription.id);
        await users.updateMany(
          { stripeSubscriptionId: subId },
          {
            $set: {
              subscriptionPlan: 'free',
              subscriptionExpiresAt: null,
              stripeSubscriptionId: null,
              updatedAt: new Date(),
            },
          }
        );
        // Preserve historical paid transaction status while recording cancellation metadata
        await transactions.updateMany(
          { stripeSubscriptionId: subId },
          {
            $set: {
              subscriptionCancelled: true,
              cancelledAt: new Date(),
              updatedAt: new Date(),
            },
          }
        );
        break;
      }

      default:
        break;
    }

    return res.json({ received: true });
  } catch (err) {
    console.error('Stripe webhook processing error:', err);
    return res.status(500).json({ message: 'Webhook processing failed.' });
  }
}

// List available subscription plans (public info for UI)
router.get('/payments/plans', (_req, res) => {
  return res.json({
    plans: Object.values(SUBSCRIPTION_PLANS),
  });
});

// Vendor only: Create Stripe Checkout Session (server decides pricing & vendor identity)
router.post(
  '/payments/create-checkout-session',
  verifyJWT,
  verifyRole('vendor'),
  async (req, res, next) => {
    try {
      const stripe = getStripe();
      if (!stripe) {
        return res.status(503).json({
          message: 'Stripe is not configured on the server yet. Add STRIPE_SECRET_KEY to .env.',
          code: 'STRIPE_NOT_CONFIGURED',
        });
      }

      const planKey = req.body?.plan === 'yearly' ? 'yearly' : 'monthly';
      const plan = SUBSCRIPTION_PLANS[planKey];

      const clientUrl = getClientUrl();
      const session = await stripe.checkout.sessions.create({
        mode: 'subscription',
        payment_method_types: ['card'],
        customer_email: req.user.email,
        line_items: [
          {
            price_data: {
              currency: plan.currency,
              product_data: {
                name: `WedPlan ${plan.name}`,
                description:
                  'Unlimited active wedding services, Premium Vendor Badge, and priority marketplace visibility.',
              },
              unit_amount: plan.amountCents,
              recurring: {
                interval: plan.interval,
              },
            },
            quantity: 1,
          },
        ],
        metadata: {
          vendorId: req.user.id,
          plan: plan.id,
          userEmail: req.user.email,
        },
        success_url: `${clientUrl}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${clientUrl}/payment/cancel`,
      });

      const db = await connectDB();
      const { transactions } = getCollections(db);

      await transactions.insertOne({
        vendorId: req.user.id,
        plan: plan.id,
        amount: plan.amountDisplay,
        currency: plan.currency.toUpperCase(),
        stripeSessionId: session.id,
        stripeSubscriptionId: null,
        status: TRANSACTION_STATUS.PENDING,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      return res.status(201).json({
        url: session.url,
        sessionId: session.id,
      });
    } catch (err) {
      return next(err);
    }
  }
);

// Vendor only: Read-only payment status lookup (NEVER activates Premium here!)
router.get('/payments/session/:sessionId', verifyJWT, verifyRole('vendor'), async (req, res, next) => {
  try {
    const { sessionId } = req.params;
    const db = await connectDB();
    const { transactions, users } = getCollections(db);

    const tx = await transactions.findOne({ stripeSessionId: sessionId });
    if (!tx) {
      return res.status(404).json({ message: 'Transaction record not found.' });
    }

    if (toIdString(tx.vendorId) !== req.user.id) {
      return res.status(403).json({
        message: 'Forbidden: you cannot inspect another vendor payment session.',
      });
    }

    const freshUser = await users.findOne(buildIdQuery(req.user.id));

    return res.json({
      transaction: {
        ...tx,
        _id: toIdString(tx._id),
      },
      subscriptionPlan: freshUser?.subscriptionPlan || 'free',
      subscriptionExpiresAt: freshUser?.subscriptionExpiresAt || null,
    });
  } catch (err) {
    return next(err);
  }
});

// Vendor only: Own transaction history
router.get('/payments/my-transactions', verifyJWT, verifyRole('vendor'), async (req, res, next) => {
  try {
    const db = await connectDB();
    const { transactions } = getCollections(db);

    const docs = await transactions
      .find({ vendorId: req.user.id })
      .sort({ createdAt: -1 })
      .toArray();

    return res.json({
      transactions: docs.map((t) => ({
        ...t,
        _id: toIdString(t._id),
      })),
    });
  } catch (err) {
    return next(err);
  }
});

// Vendor only: Cancel active Premium subscription and downgrade to Free plan
router.post(
  '/payments/cancel-subscription',
  verifyJWT,
  verifyRole('vendor'),
  async (req, res, next) => {
    try {
      const db = await connectDB();
      const { users, transactions } = getCollections(db);

      const current = await users.findOne(buildIdQuery(req.user.id));
      if (!current || current.subscriptionPlan !== 'premium') {
        return res.status(400).json({
          message: 'You do not have an active Premium subscription to cancel.',
          code: 'NO_ACTIVE_SUBSCRIPTION',
        });
      }

      const stripeSubId = current.stripeSubscriptionId;
      if (stripeSubId) {
        const stripe = getStripe();
        if (stripe) {
          try {
            await stripe.subscriptions.cancel(String(stripeSubId));
          } catch (err) {
            // Gracefully handle already-cancelled or deleted subscriptions in Stripe
            if (err?.code !== 'resource_missing') {
              console.warn('Stripe subscription cancel notice:', err.message);
            }
          }
        }
        await transactions.updateMany(
          { vendorId: req.user.id, stripeSubscriptionId: String(stripeSubId) },
          {
            $set: {
              subscriptionCancelled: true,
              cancelledAt: new Date(),
              updatedAt: new Date(),
            },
          }
        );
      }

      await users.updateOne(buildIdQuery(req.user.id), {
        $set: {
          subscriptionPlan: 'free',
          subscriptionExpiresAt: null,
          stripeSubscriptionId: null,
          updatedAt: new Date(),
        },
      });

      return res.json({
        message: 'Premium subscription cancelled. Your account has been moved to the Free plan.',
        subscriptionPlan: 'free',
        subscriptionExpiresAt: null,
      });
    } catch (err) {
      return next(err);
    }
  }
);

module.exports = router;
module.exports.stripeWebhookHandler = stripeWebhookHandler;
