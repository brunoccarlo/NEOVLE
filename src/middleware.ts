import { clerkMiddleware, createRouteMatcher } from '@clerk/nextjs/server';

// Define public routes that don't require authentication.
// Webhook and cron routes bypass Clerk (they use their own secret-based auth).
const isPublicRoute = createRouteMatcher([
  '/',
  '/sign-in(.*)',
  '/sign-up(.*)',
  '/api/webhooks/clerk',
  '/api/webhooks/stripe',
  '/api/webhooks/runpod',
  '/api/cron/(.*)', // Protected by CRON_SECRET env var, not Clerk
]);

export default clerkMiddleware(async (auth, req) => {
  if (!isPublicRoute(req)) {
    await auth.protect();
  }
});

export const config = {
  matcher: [
    // Skip Next.js internals and all static files, unless found in search params
    '/((?!_next|[^?]*\\.[^?]+$).*)',
    // Always run for API routes
    '/(api|trpc)(.*)',
  ],
};
