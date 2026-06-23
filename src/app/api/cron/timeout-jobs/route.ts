import { NextResponse } from 'next/server';
import { db } from '@/lib/db';

// Jobs stuck in PROCESSING for more than 30 minutes are considered orphaned
const TIMEOUT_MINUTES = 30;

export async function GET(req: Request) {
  // Verify the request comes from Vercel Cron (or an authorized internal caller)
  const authHeader = req.headers.get('Authorization');
  const cronSecret = process.env.CRON_SECRET;

  if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
    return new NextResponse('Unauthorized', { status: 401 });
  }

  const cutoff = new Date(Date.now() - TIMEOUT_MINUTES * 60 * 1000);

  try {
    // Find all jobs stuck in PROCESSING past the timeout window
    const orphanedJobs = await db.job.findMany({
      where: {
        status: 'PROCESSING',
        updatedAt: { lt: cutoff },
      },
      select: { id: true, userId: true, creditCost: true },
    });

    if (orphanedJobs.length === 0) {
      return NextResponse.json({ timedOut: 0, message: 'No orphaned jobs found.' });
    }

    console.log(`[cron/timeout-jobs] Found ${orphanedJobs.length} orphaned job(s).`);

    // Refund credits + mark jobs as FAILED atomically per job
    const results = await Promise.allSettled(
      orphanedJobs.map(async (job) => {
        await db.$transaction([
          db.job.update({
            where: { id: job.id },
            data: {
              status: 'FAILED',
              errorLog: `Job timed out after ${TIMEOUT_MINUTES} minutes with no response from RunPod.`,
              completedAt: new Date(),
            },
          }),
          // Refund credit(s) to the user
          db.user.update({
            where: { id: job.userId },
            data: { gpuCredits: { increment: job.creditCost } },
          }),
        ]);
        return job.id;
      }),
    );

    const succeeded = results.filter((r) => r.status === 'fulfilled').length;
    const failed = results.filter((r) => r.status === 'rejected').length;

    if (failed > 0) {
      console.error(`[cron/timeout-jobs] ${failed} job(s) failed to update.`);
    }

    return NextResponse.json({
      timedOut: succeeded,
      failedToUpdate: failed,
      jobIds: orphanedJobs.map((j) => j.id),
    });
  } catch (error) {
    console.error('[cron/timeout-jobs] Error:', error);
    return new NextResponse('Internal Server Error', { status: 500 });
  }
}
