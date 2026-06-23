import { Webhook } from 'svix';
import { headers } from 'next/headers';
import { WebhookEvent } from '@clerk/nextjs/server';
import { prisma } from '@/lib/db';

export async function POST(req: Request) {
  // Get CLERK_WEBHOOK_SECRET
  const WEBHOOK_SECRET = process.env.CLERK_WEBHOOK_SECRET;

  if (!WEBHOOK_SECRET) {
    console.error('Missing CLERK_WEBHOOK_SECRET');
    return new Response('Please add CLERK_WEBHOOK_SECRET from Clerk Dashboard to .env', {
      status: 500,
    });
  }

  // Get headers
  const headerPayload = await headers();
  const svix_id = headerPayload.get('svix-id');
  const svix_timestamp = headerPayload.get('svix-timestamp');
  const svix_signature = headerPayload.get('svix-signature');

  // If there are no headers, error out
  if (!svix_id || !svix_timestamp || !svix_signature) {
    return new Response('Error: Missing svix headers', {
      status: 400,
    });
  }

  // Get the body
  const payload = await req.json();
  const body = JSON.stringify(payload);

  // Create a new Svix instance with your secret
  const wh = new Webhook(WEBHOOK_SECRET);

  let evt: WebhookEvent;

  // Verify the payload with the headers
  try {
    evt = wh.verify(body, {
      'svix-id': svix_id,
      'svix-timestamp': svix_timestamp,
      'svix-signature': svix_signature,
    }) as WebhookEvent;
  } catch (err) {
    console.error('Error verifying webhook:', err);
    return new Response('Error verifying signature', {
      status: 400,
    });
  }

  const eventType = evt.type;

  if (eventType === 'user.created') {
    const { id, email_addresses } = evt.data;
    const email = email_addresses[0]?.email_address;

    if (!id || !email) {
      return new Response('Error: Missing clerkUserId or email', { status: 400 });
    }

    try {
      await prisma.user.create({
        data: {
          clerkUserId: id,
          email: email,
          plan: 'FREE',
          gpuCredits: 5, // Free tier starts with 5 credits
        },
      });
      return new Response('User successfully created in local database', { status: 201 });
    } catch (dbErr) {
      console.error('DB Error creating user:', dbErr);
      return new Response('Database error', { status: 500 });
    }
  }

  if (eventType === 'user.updated') {
    const { id, email_addresses } = evt.data;
    const email = email_addresses[0]?.email_address;

    if (!id || !email) {
      return new Response('Error: Missing clerkUserId or email', { status: 400 });
    }

    try {
      await prisma.user.update({
        where: { clerkUserId: id },
        data: { email },
      });
      return new Response('User successfully updated in database', { status: 200 });
    } catch (dbErr) {
      console.error('DB Error updating user:', dbErr);
      return new Response('Database error', { status: 500 });
    }
  }

  if (eventType === 'user.deleted') {
    const { id } = evt.data;

    if (!id) {
      return new Response('Error: Missing clerkUserId', { status: 400 });
    }

    try {
      await prisma.user.delete({
        where: { clerkUserId: id },
      });
      return new Response('User successfully deleted from database', { status: 200 });
    } catch (dbErr) {
      console.error('DB Error deleting user:', dbErr);
      return new Response('Database error', { status: 500 });
    }
  }

  return new Response('Webhook received and parsed', { status: 200 });
}
