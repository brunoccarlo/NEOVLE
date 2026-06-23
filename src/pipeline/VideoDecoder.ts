/**
 * VideoDecoder
 *
 * Decodes video files using HTMLVideoElement for browser-based frame extraction.
 * Supports frame-accurate seeking, frame capture via OffscreenCanvas, and
 * thumbnail generation.
 *
 * Usage:
 *   const decoder = new VideoDecoder();
 *   const metadata = await decoder.load(file);
 *   const frame = await decoder.getFrameAtTime(1.5);
 *   decoder.dispose();
 */

import type { VideoMetadata } from './types';

/**
 * Default frame rate assumption when the browser cannot determine the actual
 * rate from the container metadata. 30 fps is a safe middle-ground.
 */
const DEFAULT_FRAME_RATE = 30;

/**
 * Tolerance in seconds when comparing currentTime to the target seek time.
 * Seeking in browsers is not perfectly precise; we accept ±1 ms.
 */
const SEEK_TOLERANCE = 0.001;

export class VideoDecoder {
  private video: HTMLVideoElement | null = null;
  private canvas: OffscreenCanvas | null = null;
  private ctx: OffscreenCanvasRenderingContext2D | null = null;
  private objectUrl: string | null = null;
  private metadata: VideoMetadata | null = null;
  private disposed = false;

  // ─── Public API ──────────────────────────────────────────────────────

  /**
   * Load a video file and extract its metadata.
   * The returned promise resolves once the video is ready for seeking.
   */
  async load(file: File): Promise<VideoMetadata> {
    this.assertNotDisposed();

    // Clean up any previous load
    this.releaseResources();

    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    // Prevent the browser from limiting decode to visible area
    video.preload = 'auto';
    // Prevent display — we only use this for frame extraction
    video.style.display = 'none';

    this.objectUrl = URL.createObjectURL(file);
    video.src = this.objectUrl;
    this.video = video;

    // Wait for enough data to determine duration & dimensions
    await this.waitForEvent(video, 'loadedmetadata');
    // Wait for the first frame to be available for rendering
    await this.waitForEvent(video, 'loadeddata');

    const frameRate = this.detectFrameRate(video);

    this.metadata = {
      duration: video.duration,
      frameRate,
      width: video.videoWidth,
      height: video.videoHeight,
      frameCount: Math.round(video.duration * frameRate),
      codec: this.detectCodec(file),
    };

    // Prepare the offscreen canvas at native resolution
    this.canvas = new OffscreenCanvas(video.videoWidth, video.videoHeight);
    this.ctx = this.canvas.getContext('2d') as OffscreenCanvasRenderingContext2D;
    if (!this.ctx) {
      throw new Error('Failed to create 2D rendering context for frame capture.');
    }

    return { ...this.metadata };
  }

  /**
   * Seek to a specific frame index (0-based).
   * Resolves once the video element has settled on the target time.
   */
  async seekToFrame(frameIndex: number): Promise<void> {
    this.assertReady();
    const meta = this.metadata!;
    const timeSec = frameIndex / meta.frameRate;
    await this.seekToTime(timeSec);
  }

  /**
   * Capture the current video frame as ImageData.
   * Must be called after a successful seek.
   */
  getCurrentFrame(): ImageData {
    this.assertReady();
    const video = this.video!;
    const ctx = this.ctx!;
    const canvas = this.canvas!;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return ctx.getImageData(0, 0, canvas.width, canvas.height);
  }

  /**
   * Convenience: seek to the given time and return the frame.
   */
  async getFrameAtTime(timeSec: number): Promise<ImageData> {
    this.assertReady();
    await this.seekToTime(timeSec);
    return this.getCurrentFrame();
  }

  /**
   * Generate a thumbnail (data URL) from the first frame of the video.
   * Returns a JPEG at reduced quality for fast display.
   */
  async getThumbnail(): Promise<string> {
    this.assertReady();
    await this.seekToTime(0);

    const video = this.video!;
    // Use a smaller canvas for the thumbnail
    const thumbWidth = 320;
    const thumbHeight = Math.round(
      (video.videoHeight / video.videoWidth) * thumbWidth
    );

    const thumbCanvas = new OffscreenCanvas(thumbWidth, thumbHeight);
    const thumbCtx = thumbCanvas.getContext('2d')!;
    thumbCtx.drawImage(video, 0, 0, thumbWidth, thumbHeight);

    const blob = await thumbCanvas.convertToBlob({
      type: 'image/jpeg',
      quality: 0.7,
    });
    return URL.createObjectURL(blob);
  }

  /**
   * Release all resources (video element, object URL, canvas).
   * The decoder cannot be used after calling dispose().
   */
  dispose(): void {
    this.releaseResources();
    this.disposed = true;
  }

  /**
   * Get the currently loaded video metadata, or null if not loaded.
   */
  getMetadata(): VideoMetadata | null {
    return this.metadata ? { ...this.metadata } : null;
  }

  /**
   * Get the underlying HTMLVideoElement (for advanced use cases such as
   * direct WebGL texture uploads). Returns null if not loaded.
   */
  getVideoElement(): HTMLVideoElement | null {
    return this.video;
  }

  // ─── Private Helpers ─────────────────────────────────────────────────

  /**
   * Seek the video element to the exact time and wait for the frame to
   * be ready. Uses the 'seeked' event for frame-accurate positioning.
   */
  private async seekToTime(timeSec: number): Promise<void> {
    const video = this.video!;
    const clampedTime = Math.max(0, Math.min(timeSec, video.duration));

    // If we're already at the target time, skip the seek
    if (Math.abs(video.currentTime - clampedTime) < SEEK_TOLERANCE) {
      return;
    }

    return new Promise<void>((resolve, reject) => {
      const onSeeked = () => {
        cleanup();
        resolve();
      };
      const onError = () => {
        cleanup();
        reject(new Error(`Seek failed at time ${clampedTime}s`));
      };
      const cleanup = () => {
        video.removeEventListener('seeked', onSeeked);
        video.removeEventListener('error', onError);
      };

      video.addEventListener('seeked', onSeeked, { once: true });
      video.addEventListener('error', onError, { once: true });
      video.currentTime = clampedTime;
    });
  }

  /**
   * Wait for a specific event on the video element.
   * Rejects if an error event fires first.
   */
  private waitForEvent(
    video: HTMLVideoElement,
    eventName: string
  ): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      // If the readyState already satisfies the event, resolve immediately
      if (eventName === 'loadedmetadata' && video.readyState >= 1) {
        resolve();
        return;
      }
      if (eventName === 'loadeddata' && video.readyState >= 2) {
        resolve();
        return;
      }

      const onEvent = () => {
        cleanup();
        resolve();
      };
      const onError = () => {
        cleanup();
        const mediaError = video.error;
        reject(
          new Error(
            `Video loading failed: ${mediaError?.message ?? 'unknown error'} (code ${mediaError?.code})`
          )
        );
      };
      const cleanup = () => {
        video.removeEventListener(eventName, onEvent);
        video.removeEventListener('error', onError);
      };

      video.addEventListener(eventName, onEvent, { once: true });
      video.addEventListener('error', onError, { once: true });
    });
  }

  /**
   * Attempt to detect the frame rate from the video element.
   *
   * Modern browsers expose `video.getVideoPlaybackQuality()` which, combined
   * with duration, can hint at frame rate. However the most reliable browser
   * API is the non-standard `webkitVideoDecodedByteCount` or checking the
   * `VideoPlaybackQuality` after a brief play.
   *
   * For simplicity and reliability, we use a heuristic:
   * - If `requestVideoFrameCallback` is available, we'll measure the actual
   *   frame interval during the first second. But since we're not playing,
   *   we fall back to common frame rates based on the file's duration and
   *   dimension patterns (broadcast vs. cinema).
   *
   * In practice, the user can override this in the sync settings.
   */
  private detectFrameRate(video: HTMLVideoElement): number {
    // The HTMLVideoElement does not directly expose frame rate.
    // We'll use a reasonable default. If the video duration and reported
    // quality metrics are available, we try to infer from them.
    try {
      const quality = video.getVideoPlaybackQuality?.();
      if (quality && quality.totalVideoFrames > 0 && video.duration > 0) {
        const estimated = quality.totalVideoFrames / video.duration;
        // Sanity-check: frame rate should be between 10 and 120
        if (estimated >= 10 && estimated <= 120) {
          return Math.round(estimated * 100) / 100;
        }
      }
    } catch {
      // getVideoPlaybackQuality may not be available
    }

    return DEFAULT_FRAME_RATE;
  }

  /**
   * Try to determine the codec from the file's MIME type.
   * This is a best-effort extraction; full codec detection would require
   * parsing the container (e.g. reading the moov atom in MP4).
   */
  private detectCodec(file: File): string {
    const type = file.type.toLowerCase();
    if (type.includes('mp4') || type.includes('h264') || type.includes('avc')) {
      return 'h264';
    }
    if (type.includes('webm') || type.includes('vp9')) {
      return 'vp9';
    }
    if (type.includes('vp8')) {
      return 'vp8';
    }
    if (type.includes('ogg') || type.includes('theora')) {
      return 'theora';
    }
    // Return raw MIME if we can't determine a specific codec
    return type || 'unknown';
  }

  /**
   * Release all internal resources without marking the decoder as disposed.
   */
  private releaseResources(): void {
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
    if (this.video) {
      this.video.pause();
      this.video.removeAttribute('src');
      this.video.load(); // Release media resources
      this.video = null;
    }
    this.canvas = null;
    this.ctx = null;
    this.metadata = null;
  }

  private assertNotDisposed(): void {
    if (this.disposed) {
      throw new Error('VideoDecoder has been disposed and cannot be reused.');
    }
  }

  private assertReady(): void {
    this.assertNotDisposed();
    if (!this.video || !this.metadata || !this.ctx) {
      throw new Error(
        'VideoDecoder is not ready. Call load() first and wait for it to resolve.'
      );
    }
  }
}
