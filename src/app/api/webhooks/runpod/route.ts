import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';

export async function POST(req: Request) {
  try {
    const payload = await req.json();
    const { jobId, status, outputFileUrl, error } = payload;

    if (!jobId || !status) {
      return new Response('Error: Missing jobId or status parameter', { status: 400 });
    }

    // Find local Job record in Postgres matching RunPod job ID
    const job = await prisma.job.findUnique({
      where: { runpodJobId: jobId },
      include: { user: true },
    });

    if (!job) {
      console.warn(`Webhook received for unregistered RunPod job ID: ${jobId}`);
      return new Response('Job record not found', { status: 404 });
    }

    if (status === 'COMPLETED') {
      await prisma.job.update({
        where: { runpodJobId: jobId },
        data: {
          status: 'COMPLETED',
          completedAt: new Date(),
          outputFileUrl: outputFileUrl,
        },
      });
      console.log(`Job ${jobId} successfully completed. Output: ${outputFileUrl}`);
    } else if (status === 'FAILED') {
      // Update job as FAILED
      await prisma.job.update({
        where: { runpodJobId: jobId },
        data: {
          status: 'FAILED',
          errorLog: error || 'Unknown processing error in GPU worker',
        },
      });

      // Refund the 1 GPU credit back to the user
      await prisma.user.update({
        where: { id: job.userId },
        data: {
          gpuCredits: {
            increment: 1,
          },
        },
      });
      console.log(`Job ${jobId} failed. Refunded 1 credit to user ID: ${job.userId}. Error: ${error}`);
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    console.error('Error handling RunPod Serverless Webhook:', error);
    return new Response('Internal Webhook Error', { status: 500 });
  }
}
