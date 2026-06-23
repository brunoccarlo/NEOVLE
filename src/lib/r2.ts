import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

const bucketName = process.env.R2_BUCKET_NAME || '';
const endpoint = process.env.R2_ENDPOINT || ''; // Cloudflare R2 endpoint URL: https://<account_id>.r2.cloudflarestorage.com
const accessKeyId = process.env.R2_ACCESS_KEY_ID || '';
const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY || '';

// Initialize S3 client for Cloudflare R2
export const r2Client = new S3Client({
  region: 'auto',
  endpoint,
  credentials: {
    accessKeyId,
    secretAccessKey,
  },
});

/**
 * Generates a presigned URL for uploading a file to Cloudflare R2 directly from the browser.
 * @param key The destination path/filename in the bucket
 * @param contentType The MIME type of the file (e.g., 'video/mp4')
 * @param expiresInSeconds Expiration time in seconds (default 3600s / 1 hour)
 */
export async function getPresignedUploadUrl(
  key: string,
  contentType: string,
  expiresInSeconds = 3600
): Promise<string> {
  const command = new PutObjectCommand({
    Bucket: bucketName,
    Key: key,
    ContentType: contentType,
  });

  return getSignedUrl(r2Client, command, { expiresIn: expiresInSeconds });
}

/**
 * Generates a presigned URL for downloading a file securely from Cloudflare R2.
 * @param key The path/filename in the bucket
 * @param expiresInSeconds Expiration time in seconds (default 3600s / 1 hour)
 */
export async function getPresignedDownloadUrl(
  key: string,
  expiresInSeconds = 3600
): Promise<string> {
  const command = new GetObjectCommand({
    Bucket: bucketName,
    Key: key,
  });

  return getSignedUrl(r2Client, command, { expiresIn: expiresInSeconds });
}
