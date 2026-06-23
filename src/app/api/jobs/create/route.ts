import { auth } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import { db } from '@/lib/db';

export async function POST(req: Request) {
  const { userId } = await auth();

  if (!userId) {
    return new NextResponse('Unauthorized', { status: 401 });
  }

  let jobId: string | undefined;

  try {
    const { projectId, effect, numViews, displayProfileId } = await req.json();

    if (!projectId || !numViews) {
      return new NextResponse('Missing required parameters: projectId or numViews', { status: 400 });
    }

    // ─── Resolve all data in parallel before the transaction ────────────────
    const [dbUser, project] = await Promise.all([
      db.user.findUnique({ where: { clerkUserId: userId } }),
      db.project.findUnique({ where: { id: projectId } }),
    ]);

    if (!dbUser) {
      return new NextResponse('User not found', { status: 404 });
    }

    if (dbUser.gpuCredits <= 0) {
      return new NextResponse(
        'Insufficient GPU credits. Please upgrade or purchase credits.',
        { status: 403 },
      );
    }

    if (!project || project.userId !== dbUser.id) {
      return new NextResponse('Project not found or access denied', { status: 404 });
    }

    // Resolve display profile
    const profileId = displayProfileId || project.displayProfileId;
    let displayProfile: Record<string, unknown> = {};

    if (profileId) {
      const profile = await db.displayProfile.findUnique({ where: { id: profileId } });
      if (profile) {
        displayProfile = {
          lpi: profile.lpi,
          physicalWidthMm: profile.physicalWidthMm,
          panelWidth: profile.panelWidth,
          panelHeight: profile.panelHeight,
          offsetX: profile.offsetX,
          angle: profile.angle,
          interpolation: profile.interpolation,
          numViews: profile.numViews,
        };
      }
    }

    // Validate source video
    const views = project.viewsConfig as { storageUrl?: string }[];
    if (!views || views.length === 0) {
      return new NextResponse('Project has no uploaded views to process', { status: 400 });
    }
    const sourceVideoUrl = views[0]?.storageUrl;
    if (!sourceVideoUrl) {
      return new NextResponse(
        'Original source video has not been uploaded to storage yet',
        { status: 400 },
      );
    }

    // RunPod configuration
    const runpodApiKey = process.env.RUNPOD_API_KEY;
    const endpointId = process.env.RUNPOD_ENDPOINT_ID;
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://neovle.com';

    if (!runpodApiKey || !endpointId) {
      console.error('Missing RunPod Serverless API configurations');
      return new NextResponse('GPU Service Configuration Error', { status: 500 });
    }

    // ─── ATOMIC: debit credit + create job record in one transaction ─────────
    const job = await db.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: {
          clerkUserId: userId,
          gpuCredits: { gt: 0 }, // re-check inside transaction (optimistic lock)
        },
        data: { gpuCredits: { decrement: 1 } },
        select: { gpuCredits: true },
      });

      // If update matched 0 rows, the "where" condition failed (race condition)
      if (updated.gpuCredits < 0) {
        throw new Error('INSUFFICIENT_CREDITS');
      }

      return tx.job.create({
        data: {
          projectId: project.id,
          userId: dbUser.id,
          status: 'PROCESSING',
          creditCost: 1,
        },
      });
    });

    jobId = job.id;

    // ─── Dispatch to RunPod (outside transaction to avoid long TX hold) ──────
    const runpodUrl = `https://api.runpod.ai/v1/${endpointId}/run`;

    const runpodRes = await fetch(runpodUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${runpodApiKey}`,
      },
      body: JSON.stringify({
        input: {
          job_id: job.id,
          source_video_url: sourceVideoUrl,
          effect: effect || '3d_depth_parallax',
          num_views: numViews,
          display_profile: displayProfile,
          sync_strategy: project.syncStrategy || {},
          webhook_url: `${appUrl}/api/webhooks/runpod`,
        },
      }),
    });

    if (!runpodRes.ok) {
      const errorText = await runpodRes.text();
      throw new Error(`RunPod serverless request failed: ${errorText}`);
    }

    const { id: runpodJobId } = await runpodRes.json();

    // Update job with RunPod job ID
    await db.job.update({
      where: { id: job.id },
      data: { runpodJobId },
    });

    return NextResponse.json({
      jobId: job.id,
      runpodJobId,
      status: 'PROCESSING',
    });
  } catch (error: any) {
    console.error('Error dispatching RunPod Serverless job:', error);

    if (error.message === 'INSUFFICIENT_CREDITS') {
      return new NextResponse(
        'Insufficient GPU credits. Please upgrade or purchase credits.',
        { status: 403 },
      );
    }

    // If RunPod dispatch failed but we already debited, refund the credit
    if (jobId) {
      try {
        await db.$transaction([
          db.user.update({
            where: { clerkUserId: userId },
            data: { gpuCredits: { increment: 1 } },
          }),
          db.job.update({
            where: { id: jobId },
            data: {
              status: 'FAILED',
              errorLog: error.message || 'RunPod dispatch failed',
            },
          }),
        ]);
        console.log(`Refunded 1 credit to user ${userId} after RunPod dispatch failure.`);
      } catch (refundError) {
        console.error('CRITICAL: Failed to refund credit after dispatch error:', refundError);
      }
    }

    return new NextResponse('GPU Job Dispatch Error', { status: 500 });
  }
}
