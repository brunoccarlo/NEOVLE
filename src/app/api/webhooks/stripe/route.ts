import { headers } from 'next/headers';
import { NextResponse } from 'next/server';
import { stripe } from '@/lib/stripe';
import { db } from '@/lib/db';
import Stripe from 'stripe';

const PLAN_CREDITS_ALLOCATION: Record<string, number> = {
  STARTER: 50,
  CREATOR: 200,
  STUDIO: 600,
  AGENCY: 2000,
  FREE: 5,
};

export async function POST(req: Request) {
  const body = await req.text();
  const headersPayload = await headers();
  const signature = headersPayload.get('stripe-signature');

  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!webhookSecret) {
    console.error('Missing STRIPE_WEBHOOK_SECRET');
    return new Response('Stripe Webhook Secret not configured', { status: 500 });
  }

  if (!signature) {
    return new Response('Missing stripe-signature header', { status: 400 });
  }

  let event: Stripe.Event;

  try {
    event = stripe.webhooks.constructEvent(body, signature, webhookSecret);
  } catch (err: any) {
    console.error(`Webhook signature verification failed: ${err.message}`);
    return new Response(`Webhook Error: ${err.message}`, { status: 400 });
  }

  // ─── Idempotency guard: skip already-processed events ─────────────────────
  try {
    await db.processedStripeEvent.create({ data: { id: event.id } });
  } catch {
    // Unique constraint violation → event already processed
    console.log(`Stripe event ${event.id} already processed, skipping.`);
    return NextResponse.json({ received: true, skipped: true });
  }

  const session = event.data.object as any;

  try {
    switch (event.type) {
      // 1. Checkout session completed (one-time credit purchases & initial subscriptions)
      case 'checkout.session.completed': {
        const metadata = session.metadata;

        if (session.mode === 'payment' && metadata?.type === 'credits') {
          const clerkUserId = metadata.clerkUserId as string;
          const creditsToBuy = parseInt(metadata.amount, 10);

          if (clerkUserId && !isNaN(creditsToBuy)) {
            await db.user.update({
              where: { clerkUserId },
              data: { gpuCredits: { increment: creditsToBuy } },
            });
            console.log(`Credited ${creditsToBuy} credits to Clerk User: ${clerkUserId}`);
          }
        }
        break;
      }

      // 2. Invoice paid (recurring subscription renewals)
      case 'invoice.paid': {
        const customerId = session.customer as string;
        const subscriptionId = session.subscription as string;

        if (customerId && subscriptionId) {
          const subscription = await stripe.subscriptions.retrieve(subscriptionId);
          const priceId = subscription.items.data[0]?.price.id;

          let detectedPlan: 'STARTER' | 'CREATOR' | 'STUDIO' | 'AGENCY' = 'STARTER';

          if (priceId === process.env.STRIPE_PRICE_CREATOR) {
            detectedPlan = 'CREATOR';
          } else if (priceId === process.env.STRIPE_PRICE_STUDIO) {
            detectedPlan = 'STUDIO';
          } else if (priceId === process.env.STRIPE_PRICE_AGENCY) {
            detectedPlan = 'AGENCY';
          }

          const monthlyCredits = PLAN_CREDITS_ALLOCATION[detectedPlan];

          await db.user.update({
            where: { stripeCustomerId: customerId },
            data: { plan: detectedPlan, gpuCredits: monthlyCredits },
          });
          console.log(
            `Updated subscription plan for customer ${customerId} → ${detectedPlan} (${monthlyCredits} credits)`,
          );
        }
        break;
      }

      // 3. Subscription deleted/cancelled
      case 'customer.subscription.deleted': {
        const customerId = session.customer as string;

        if (customerId) {
          await db.user.update({
            where: { stripeCustomerId: customerId },
            data: { plan: 'FREE', gpuCredits: PLAN_CREDITS_ALLOCATION.FREE },
          });
          console.log(`Downgraded customer ${customerId} to FREE after cancellation`);
        }
        break;
      }

      default:
        console.log(`Unhandled Stripe event type: ${event.type}`);
    }

    return NextResponse.json({ received: true });
  } catch (dbError) {
    console.error('Database update error in Stripe Webhook:', dbError);
    return new Response('Database Error in Webhook processing', { status: 500 });
  }
}
