/**
 * Uploads a File directly to Cloudflare R2 from the browser using a presigned URL.
 * @param file The File object from the browser input
 * @param onProgress Optional callback to track upload progress (0 to 100)
 * @returns An object containing the public/proxied URL and R2 key of the uploaded file
 */
export async function uploadFileToR2(
  file: File,
  onProgress?: (percent: number) => void
): Promise<{ fileUrl: string; key: string }> {
  // 1. Request a presigned PUT URL from our Next.js API route
  const presignRes = await fetch('/api/storage/presign', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      filename: file.name,
      contentType: file.type,
    }),
  });

  if (!presignRes.ok) {
    const errorText = await presignRes.text();
    throw new Error(`Storage error: ${errorText}`);
  }

  const { uploadUrl, key, fileUrl } = await presignRes.json();

  // 2. Perform the PUT upload directly to Cloudflare R2 via XHR to monitor progress
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl, true);
    
    // Cloudflare R2 PUT request requires the exact Content-Type header
    xhr.setRequestHeader('Content-Type', file.type);

    if (onProgress) {
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          const percentComplete = Math.round((event.loaded / event.total) * 100);
          onProgress(percentComplete);
        }
      };
    }

    xhr.onload = () => {
      if (xhr.status === 200) {
        resolve({ fileUrl, key });
      } else {
        reject(new Error(`Upload failed with server status: ${xhr.status}`));
      }
    };

    xhr.onerror = () => {
      reject(new Error('Network connection error during R2 storage upload'));
    };

    xhr.send(file);
  });
}
