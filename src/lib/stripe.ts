import Stripe from 'stripe';

const stripeSecretKey = process.env.STRIPE_SECRET_KEY || '';

export const stripe = new Stripe(stripeSecretKey, {
  apiVersion: '2024-12-18-preview' as any, // Use standard stable or previews
  typescript: true,
});

// Price IDs matching Stripe dashboard settings
export const PLAN_PRICES = {
  STARTER: process.env.STRIPE_PRICE_STARTER || 'price_starter_mock',
  CREATOR: process.env.STRIPE_PRICE_CREATOR || 'price_creator_mock',
  STUDIO: process.env.STRIPE_PRICE_STUDIO || 'price_studio_mock',
  AGENCY: process.env.STRIPE_PRICE_AGENCY || 'price_agency_mock',
  CREDIT_PACK: process.env.STRIPE_PRICE_CREDIT_PACK || 'price_credits_mock',
};
