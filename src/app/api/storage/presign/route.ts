import { auth } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import { getPresignedUploadUrl } from '@/lib/r2';
import { db } from '@/lib/db';

// Allowed MIME types and their maximum sizes in bytes
const ALLOWED_CONTENT_TYPES: Record<string, number> = {
  'video/mp4': 500 * 1024 * 1024,   // 500 MB
  'video/webm': 500 * 1024 * 1024,  // 500 MB
  'video/quicktime': 500 * 1024 * 1024, // 500 MB .mov
  'image/jpeg': 50 * 1024 * 1024,   // 50 MB
  'image/png': 50 * 1024 * 1024,    // 50 MB
  'image/webp': 50 * 1024 * 1024,   // 50 MB
};

// Per-plan upload limits (total concurrent uploads, not individual file size)
const PLAN_UPLOAD_QUOTA: Record<string, number> = {
  FREE: 3,
  STARTER: 10,
  CREATOR: 30,
  STUDIO: 100,
  AGENCY: 500,
};

export async function POST(req: Request) {
  const { userId } = await auth();

  if (!userId) {
    return new NextResponse('Unauthorized', { status: 401 });
  }

  try {
    const { filename, contentType, fileSize } = await req.json();

    // ─── Input validation ──────────────────────────────────────────────────
    if (!filename || !contentType) {
      return new NextResponse('Missing required fields: filename or contentType', { status: 400 });
    }

    const maxBytes = ALLOWED_CONTENT_TYPES[contentType];
    if (maxBytes === undefined) {
      return new NextResponse(
        `Content type "${contentType}" is not allowed. Accepted types: ${Object.keys(ALLOWED_CONTENT_TYPES).join(', ')}`,
        { status: 415 },
      );
    }

    if (typeof fileSize === 'number' && fileSize > maxBytes) {
      const maxMB = Math.round(maxBytes / 1024 / 1024);
      return new NextResponse(
        `File size ${Math.round(fileSize / 1024 / 1024)} MB exceeds the ${maxMB} MB limit for ${contentType}`,
        { status: 413 },
      );
    }

    // ─── Plan-based quota check ────────────────────────────────────────────
    const dbUser = await db.user.findUnique({
      where: { clerkUserId: userId },
      select: { id: true, plan: true },
    });

    if (!dbUser) {
      return new NextResponse('User not found', { status: 404 });
    }

    const uploadLimit = PLAN_UPLOAD_QUOTA[dbUser.plan] ?? PLAN_UPLOAD_QUOTA.FREE;
    const activeProjectCount = await db.project.count({
      where: { userId: dbUser.id },
    });

    if (activeProjectCount >= uploadLimit) {
      return new NextResponse(
        `Upload quota reached (${uploadLimit} projects on your ${dbUser.plan} plan). Please upgrade to upload more.`,
        { status: 429 },
      );
    }

    // ─── Generate presigned URL ────────────────────────────────────────────
    const safeFilename = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
    const key = `uploads/${userId}/${Date.now()}_${safeFilename}`;

    const uploadUrl = await getPresignedUploadUrl(key, contentType);

    const r2PublicDomain =
      process.env.NEXT_PUBLIC_R2_PUBLIC_DOMAIN ||
      `https://pub-${process.env.R2_BUCKET_NAME}.r2.dev`;
    const fileUrl = `${r2PublicDomain}/${key}`;

    return NextResponse.json({ uploadUrl, key, fileUrl });
  } catch (error) {
    console.error('Error creating R2 presigned URL:', error);
    return new NextResponse('Internal Storage Error', { status: 500 });
  }
}
