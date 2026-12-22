const Stripe = require('stripe');

let stripeClient = null;

function getStripe() {
  if (stripeClient) return stripeClient;
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key || key.includes('replace_with_your') || key.includes('your_stripe')) {
    return null;
  }
  stripeClient = new Stripe(key, {
    apiVersion: '2024-12-18.acacia',
  });
  return stripeClient;
}

function isStripeConfigured() {
  return Boolean(getStripe());
}

module.exports = {
  getStripe,
  isStripeConfigured,
};
