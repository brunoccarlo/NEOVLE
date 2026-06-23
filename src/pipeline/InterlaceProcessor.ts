/**
 * InterlaceProcessor
 *
 * Orchestrates frame-by-frame lenticular interlacing across multiple
 * synchronized video streams. For each output frame it:
 *   1. Calculates the timestamp based on the SyncStrategy
 *   2. Seeks all VideoDecoder instances to the corresponding frame
 *   3. Uploads frame textures to the WebGL LenticularRenderer
 *   4. Renders the interlaced frame
 *   5. Reads pixels back as ImageData
 *   6. Yields the frame to the consumer (encoder, preview, etc.)
 *
 * Supports cancellation via AbortController and reports detailed
 * processing progress including ETA.
 *
 * Usage:
 *   const processor = new InterlaceProcessor(decoders, renderer, strategy, syncProcessor);
 *   for await (const frame of processor.process(onProgress)) {
 *     // feed frame to encoder
 *   }
 */

import type {
  SyncStrategy,
  ProcessingProgress,
  ILenticularRenderer,
} from './types';
import type { VideoDecoder } from './VideoDecoder';
import type { SyncProcessor } from './SyncProcessor';

export class InterlaceProcessor {
  private decoders: VideoDecoder[];
  private renderer: ILenticularRenderer;
  private strategy: SyncStrategy;
  private syncProcessor: SyncProcessor;
  private abortController: AbortController;
  private totalFrames: number;
  private startTime = 0;
  private framesProcessed = 0; // Bug 5 fix: track actual frames completed

  /**
   * @param decoders     Array of VideoDecoder instances, one per view (up to 6).
   *                     Must already be loaded (load() resolved).
   * @param renderer     The WebGL-based lenticular renderer.
   * @param strategy     Sync strategy computed by SyncProcessor.
   * @param syncProcessor  SyncProcessor instance for time mapping.
   */
  constructor(
    decoders: VideoDecoder[],
    renderer: ILenticularRenderer,
    strategy: SyncStrategy,
    syncProcessor: SyncProcessor
  ) {
    if (decoders.length === 0) {
      throw new Error('InterlaceProcessor requires at least one VideoDecoder.');
    }
    if (decoders.length > 6) {
      throw new Error('InterlaceProcessor supports a maximum of 6 views.');
    }

    this.decoders = decoders;
    this.renderer = renderer;
    this.strategy = strategy;
    this.syncProcessor = syncProcessor;
    this.abortController = new AbortController();
    this.totalFrames = this.syncProcessor.getOutputFrameCount(strategy);
  }

  // ─── Public API ──────────────────────────────────────────────────────

  /**
   * Process all frames as an async generator.
   *
   * Yields one ImageData per output frame. Calls onProgress after each
   * frame with updated timing and ETA information.
   *
   * @param onProgress  Callback invoked after each frame is processed.
   */
  async *process(
    onProgress?: (progress: ProcessingProgress) => void
  ): AsyncGenerator<ImageData, void, undefined> {
    this.startTime = performance.now();
    this.framesProcessed = 0;

    for (let frameIdx = 0; frameIdx < this.totalFrames; frameIdx++) {
      // ── Check for cancellation ──────────────────────────────────
      if (this.abortController.signal.aborted) {
        return;
      }

      // ── Seek all decoders to the correct time ───────────────────
      await this.seekAllDecoders(frameIdx);

      // ── Check again after async work ────────────────────────────
      if (this.abortController.signal.aborted) {
        return;
      }

      // ── Upload textures and render ──────────────────────────────
      this.uploadTextures(frameIdx);
      this.renderer.renderFrame();
      const interlacedFrame = this.renderer.readPixels();

      this.framesProcessed = frameIdx + 1; // update after each frame

      // ── Report progress ─────────────────────────────────────────
      if (onProgress) {
        onProgress(this.buildProgress(frameIdx));
      }

      yield interlacedFrame;
    }
  }

  /**
   * Cancel the processing pipeline.
   * The generator will stop yielding frames after the current one completes.
   */
  cancel(): void {
    this.abortController.abort();
  }

  /**
   * Estimate the total processing time in milliseconds, based on
   * current throughput. Returns -1 if processing hasn't started yet
   * or no frames have been processed.
   *
   * Bug 5 fix: was dividing by Math.max(1,1) = 1 always.
   * Now uses the actual number of frames completed.
   */
  getEstimatedTime(): number {
    if (this.startTime === 0 || this.framesProcessed === 0) {
      return -1;
    }
    const elapsed = performance.now() - this.startTime;
    const msPerFrame = elapsed / this.framesProcessed;
    return msPerFrame * this.totalFrames;
  }

  /**
   * Get the total number of output frames that will be produced.
   */
  getTotalFrames(): number {
    return this.totalFrames;
  }

  /**
   * Check if the processor was cancelled.
   */
  isCancelled(): boolean {
    return this.abortController.signal.aborted;
  }

  // ─── Private Helpers ─────────────────────────────────────────────────

  /**
   * Seek all video decoders to the appropriate time for the given
   * output frame index. Uses SyncProcessor's time mapping to handle
   * FPS conversion, looping, and padding.
   *
   * Seeks are dispatched in parallel for performance.
   */
  private async seekAllDecoders(outputFrameIndex: number): Promise<void> {
    const seekPromises = this.decoders.map(async (decoder, viewIndex) => {
      const meta = decoder.getMetadata();
      if (!meta) {
        throw new Error(`VideoDecoder for view ${viewIndex} has no metadata. Was load() called?`);
      }

      const inputTime = this.syncProcessor.getInputTimeForFrame(
        outputFrameIndex,
        meta,
        this.strategy
      );

      // Sentinel value -1 means this view has no frame at this time
      // (pad-black mode). We'll handle this in uploadTextures.
      if (inputTime < 0) {
        return;
      }

      await decoder.getFrameAtTime(inputTime);
    });

    await Promise.all(seekPromises);
  }

  /**
   * Upload the current frame from each decoder into the renderer
   * as a view texture.
   *
   * For views that have no valid frame (pad-black mode), uploads
   * a transparent/black ImageData.
   */
  private uploadTextures(outputFrameIndex: number): void {
    for (let viewIndex = 0; viewIndex < this.decoders.length; viewIndex++) {
      const decoder = this.decoders[viewIndex];
      const meta = decoder.getMetadata();

      if (!meta) continue;

      const inputTime = this.syncProcessor.getInputTimeForFrame(
        outputFrameIndex,
        meta,
        this.strategy
      );

      if (inputTime < 0) {
        // No valid frame — use a black frame
        const black = this.createBlackFrame(
          this.strategy.targetResolution.width,
          this.strategy.targetResolution.height
        );
        this.renderer.updateViewTexture(viewIndex, black);
      } else {
        const frame = decoder.getCurrentFrame();
        this.renderer.updateViewTexture(viewIndex, frame);
      }
    }
  }

  /**
   * Build a ProcessingProgress snapshot for the given frame index.
   */
  private buildProgress(currentFrame: number): ProcessingProgress {
    const elapsedMs = performance.now() - this.startTime;
    const framesCompleted = currentFrame + 1;
    const fps =
      elapsedMs > 0 ? (framesCompleted / elapsedMs) * 1000 : 0;
    const remainingFrames = this.totalFrames - framesCompleted;
    const estimatedRemainingMs =
      fps > 0 ? (remainingFrames / fps) * 1000 : 0;
    const percentage = (framesCompleted / this.totalFrames) * 100;

    return {
      currentFrame,
      totalFrames: this.totalFrames,
      fps: Math.round(fps * 100) / 100,
      elapsedMs: Math.round(elapsedMs),
      estimatedRemainingMs: Math.round(estimatedRemainingMs),
      percentage: Math.round(percentage * 100) / 100,
    };
  }

  /**
   * Create a fully black ImageData of the given dimensions.
   * All RGBA values are (0, 0, 0, 255) — opaque black.
   */
  private createBlackFrame(width: number, height: number): ImageData {
    const data = new Uint8ClampedArray(width * height * 4);
    // Fill alpha channel to 255 (fully opaque), RGB stays at 0
    for (let i = 3; i < data.length; i += 4) {
      data[i] = 255;
    }
    return new ImageData(data, width, height);
  }
}
