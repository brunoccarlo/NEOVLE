import { auth, currentUser } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import { stripe, PLAN_PRICES } from '@/lib/stripe';
import { prisma } from '@/lib/db';

export async function POST(req: Request) {
  const { userId } = await auth();
  const user = await currentUser();

  if (!userId || !user) {
    return new NextResponse('Unauthorized', { status: 401 });
  }

  try {
    const { planType, buyCreditsAmount } = await req.json();

    // 1. Get or create user record in Postgres DB
    let dbUser = await prisma.user.findUnique({
      where: { clerkUserId: userId },
    });

    if (!dbUser) {
      const email = user.emailAddresses[0]?.emailAddress;
      dbUser = await prisma.user.create({
        data: {
          clerkUserId: userId,
          email,
          plan: 'FREE',
          gpuCredits: 5,
        },
      });
    }

    let customerId = dbUser.stripeCustomerId;

    if (!customerId) {
      // Create Stripe customer
      const customer = await stripe.customers.create({
        email: dbUser.email,
        metadata: {
          clerkUserId: userId,
        },
      });
      customerId = customer.id;

      // Update in DB
      await prisma.user.update({
        where: { clerkUserId: userId },
        data: { stripeCustomerId: customerId },
      });
    }

    const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://neovle.com';
    let session;

    if (buyCreditsAmount) {
      // 2a. Buy one-time credit pack (e.g. $0.50 per credit)
      const amount = Number(buyCreditsAmount);
      if (isNaN(amount) || amount <= 0) {
        return new NextResponse('Invalid credit amount requested', { status: 400 });
      }

      session = await stripe.checkout.sessions.create({
        customer: customerId,
        payment_method_types: ['card'],
        line_items: [
          {
            price: PLAN_PRICES.CREDIT_PACK,
            quantity: amount,
          },
        ],
        mode: 'payment',
        success_url: `${appUrl}/dashboard?status=success_credits&amount=${amount}`,
        cancel_url: `${appUrl}/dashboard?status=cancelled`,
        metadata: {
          clerkUserId: userId,
          type: 'credits',
          amount: amount.toString(),
        },
      });
    } else if (planType) {
      // 2b. Subscribe to a recurring plan
      const plan = planType.toUpperCase() as keyof typeof PLAN_PRICES;
      const priceId = PLAN_PRICES[plan];

      if (!priceId || plan === 'CREDIT_PACK') {
        return new NextResponse('Invalid plan type selected', { status: 400 });
      }

      session = await stripe.checkout.sessions.create({
        customer: customerId,
        payment_method_types: ['card'],
        line_items: [
          {
            price: priceId,
            quantity: 1,
          },
        ],
        mode: 'subscription',
        success_url: `${appUrl}/dashboard?status=success_sub`,
        cancel_url: `${appUrl}/dashboard?status=cancelled`,
        metadata: {
          clerkUserId: userId,
          type: 'subscription',
          plan: planType,
        },
      });
    } else {
      return new NextResponse('Missing parameters: planType or buyCreditsAmount', { status: 400 });
    }

    return NextResponse.json({ url: session.url });
  } catch (error) {
    console.error('Error creating Stripe session:', error);
    return new NextResponse('Checkout Session Error', { status: 500 });
  }
}
