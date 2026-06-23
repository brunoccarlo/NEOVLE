/**
 * SyncProcessor
 *
 * Analyzes multiple video streams and computes alignment parameters
 * for frame-accurate synchronization. This module does NOT re-encode
 * videos — it only computes the mapping parameters that the
 * InterlaceProcessor uses during rendering.
 *
 * Responsibilities:
 *   1. Detect FPS, duration, and resolution mismatches across inputs
 *   2. Report warnings with severity levels
 *   3. Recommend a SyncStrategy that the interlace pipeline applies
 *
 * Usage:
 *   const sync = new SyncProcessor();
 *   const analysis = sync.analyze(videoMetadatas);
 *   const strategy = sync.getRecommendation();
 */

import type {
  VideoMetadata,
  SyncAnalysis,
  SyncStrategy,
  SyncWarning,
  Resolution,
  TrimMode,
  ScaleMode,
} from './types';

/**
 * Duration tolerance in seconds. Videos whose durations differ by less
 * than this are considered matching.
 */
const DURATION_TOLERANCE = 0.1;

/**
 * FPS tolerance. Frame rates within this range are considered identical
 * (e.g., 29.97 vs 30).
 */
const FPS_TOLERANCE = 0.05;

export class SyncProcessor {
  private lastAnalysis: SyncAnalysis | null = null;
  private lastStrategy: SyncStrategy | null = null;

  // ─── Public API ──────────────────────────────────────────────────────

  /**
   * Analyze an array of video metadata entries and detect mismatches.
   * At least 2 videos are required for meaningful synchronization analysis,
   * but the method also handles the single-video case gracefully.
   */
  analyze(videos: VideoMetadata[]): SyncAnalysis {
    if (videos.length === 0) {
      throw new Error('SyncProcessor.analyze() requires at least one video.');
    }

    const warnings: SyncWarning[] = [];

    // ── FPS analysis ────────────────────────────────────────────────
    const allFps = videos.map((v) => v.frameRate);
    const fpsMatch = this.allClose(allFps, FPS_TOLERANCE);
    const commonFps = this.computeCommonFps(allFps);

    if (!fpsMatch) {
      const minFps = Math.min(...allFps);
      const maxFps = Math.max(...allFps);
      const spread = maxFps - minFps;

      warnings.push({
        field: 'fps',
        message: `Frame rates differ: ${this.uniqueSorted(allFps).join(', ')} fps. ` +
          `Target will be set to ${commonFps} fps.`,
        severity: spread > 10 ? 'error' : 'warning',
      });
    }

    // ── Duration analysis ───────────────────────────────────────────
    const allDurations = videos.map((v) => v.duration);
    const durationMatch = this.allClose(allDurations, DURATION_TOLERANCE);
    const commonDuration = this.computeCommonDuration(allDurations);

    if (!durationMatch) {
      const shortest = Math.min(...allDurations).toFixed(2);
      const longest = Math.max(...allDurations).toFixed(2);
      const spread = Math.max(...allDurations) - Math.min(...allDurations);

      warnings.push({
        field: 'duration',
        message: `Durations differ: ${shortest}s – ${longest}s (Δ ${spread.toFixed(2)}s). ` +
          `Default strategy will trim to ${commonDuration.toFixed(2)}s.`,
        severity: spread > 5 ? 'error' : spread > 1 ? 'warning' : 'info',
      });
    }

    // ── Resolution analysis ─────────────────────────────────────────
    const allResolutions = videos.map((v) => ({
      width: v.width,
      height: v.height,
    }));
    const resolutionMatch = allResolutions.every(
      (r) =>
        r.width === allResolutions[0].width &&
        r.height === allResolutions[0].height
    );
    const commonResolution = this.computeCommonResolution(allResolutions);

    if (!resolutionMatch) {
      const resList = allResolutions
        .map((r) => `${r.width}×${r.height}`)
        .join(', ');
      warnings.push({
        field: 'resolution',
        message: `Resolutions differ: ${resList}. ` +
          `Output will be ${commonResolution.width}×${commonResolution.height}.`,
        severity: 'warning',
      });
    }

    // ── Codec warnings ──────────────────────────────────────────────
    const allCodecs = videos.map((v) => v.codec);
    const uniqueCodecs = [...new Set(allCodecs)];
    if (uniqueCodecs.length > 1) {
      warnings.push({
        field: 'codec',
        message: `Mixed codecs detected: ${uniqueCodecs.join(', ')}. ` +
          `This may cause slight timing differences between streams.`,
        severity: 'info',
      });
    }

    this.lastAnalysis = {
      fpsMatch,
      durationMatch,
      resolutionMatch,
      warnings,
      commonFps,
      commonDuration,
      commonResolution,
    };

    // Auto-compute the default recommendation
    this.lastStrategy = this.buildStrategy(this.lastAnalysis);

    return { ...this.lastAnalysis };
  }

  /**
   * Get the recommended sync strategy based on the last analysis.
   * Must call analyze() first.
   *
   * Optionally override individual fields (e.g., user picks a different
   * trim mode or scale mode from the UI).
   */
  getRecommendation(overrides?: Partial<SyncStrategy>): SyncStrategy {
    if (!this.lastStrategy) {
      throw new Error(
        'No analysis available. Call analyze() before getRecommendation().'
      );
    }
    return { ...this.lastStrategy, ...overrides };
  }

  /**
   * Compute the output frame index → input time mapping for a specific
   * video, taking the sync strategy into account.
   *
   * This is the core mapping function used by InterlaceProcessor:
   * given an output frame index and the original video's metadata,
   * it returns the time (in seconds) to seek that video to.
   */
  getInputTimeForFrame(
    outputFrameIndex: number,
    inputMeta: VideoMetadata,
    strategy: SyncStrategy
  ): number {
    const outputTimeSec = outputFrameIndex / strategy.targetFps;

    // Handle duration: if the input is shorter and we're looping, wrap around
    if (strategy.trimMode === 'loop-shorter' && inputMeta.duration < strategy.targetDuration) {
      const loopedTime = outputTimeSec % inputMeta.duration;
      return this.mapTimeToInputFps(loopedTime, inputMeta);
    }

    // For 'trim-to-shortest' and 'pad-black', clamp to the input's range
    if (outputTimeSec > inputMeta.duration) {
      // The InterlaceProcessor should use a black frame for pad-black mode
      return -1; // Sentinel: no valid frame
    }

    return this.mapTimeToInputFps(outputTimeSec, inputMeta);
  }

  /**
   * Compute the total number of output frames for a given strategy.
   */
  getOutputFrameCount(strategy: SyncStrategy): number {
    return Math.round(strategy.targetDuration * strategy.targetFps);
  }

  // ─── Private: FPS computation ────────────────────────────────────────

  /**
   * Determine the best common frame rate for the output.
   *
   * Strategy:
   * 1. If all inputs match (within tolerance), use that rate.
   * 2. Otherwise, use the highest rate to avoid dropped frames.
   *    (Upsampling lower-fps sources is less destructive than
   *    downsampling higher-fps sources.)
   * 3. Snap to standard rates when close (23.976, 24, 25, 29.97, 30, 50, 59.94, 60).
   */
  private computeCommonFps(rates: number[]): number {
    if (this.allClose(rates, FPS_TOLERANCE)) {
      return this.snapToStandard(rates[0]);
    }
    const maxRate = Math.max(...rates);
    return this.snapToStandard(maxRate);
  }

  /**
   * Snap a frame rate to the nearest standard rate if within tolerance.
   */
  private snapToStandard(fps: number): number {
    const standardRates = [23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60, 120];
    for (const std of standardRates) {
      if (Math.abs(fps - std) < 0.1) {
        return std;
      }
    }
    // Not near a standard rate — round to 2 decimal places
    return Math.round(fps * 100) / 100;
  }

  // ─── Private: Duration computation ───────────────────────────────────

  /**
   * By default, use the shortest duration to avoid missing content
   * from any stream. The user can override to loop-shorter.
   */
  private computeCommonDuration(durations: number[]): number {
    return Math.min(...durations);
  }

  // ─── Private: Resolution computation ─────────────────────────────────

  /**
   * Compute the common output resolution.
   *
   * Strategy:
   * - Use the maximum width and maximum height across all inputs.
   * - This ensures no content is cropped by default (the InterlaceProcessor
   *   applies cover/contain scaling per-view at render time).
   * - The result is always even dimensions (required by most codecs).
   */
  private computeCommonResolution(resolutions: Resolution[]): Resolution {
    const maxWidth = Math.max(...resolutions.map((r) => r.width));
    const maxHeight = Math.max(...resolutions.map((r) => r.height));

    return {
      width: this.ensureEven(maxWidth),
      height: this.ensureEven(maxHeight),
    };
  }

  // ─── Private: Strategy builder ───────────────────────────────────────

  /**
   * Build the default sync strategy from the analysis results.
   */
  private buildStrategy(analysis: SyncAnalysis): SyncStrategy {
    // Default trim mode: trim to shortest (safest)
    let trimMode: TrimMode = 'trim-to-shortest';
    // Default scale mode: cover (fills frame, may crop edges)
    let scaleMode: ScaleMode = 'cover';

    // If durations are very close, no trimming concern
    // If there's a large spread, suggest looping as an alternative
    // (stored as a warning, but default remains trim-to-shortest)

    return {
      targetFps: analysis.commonFps,
      targetDuration: analysis.commonDuration,
      targetResolution: { ...analysis.commonResolution },
      trimMode,
      scaleMode,
    };
  }

  // ─── Private: Time mapping ───────────────────────────────────────────

  /**
   * Map an output time to the nearest frame boundary in the input,
   * then return that frame's exact timestamp. This avoids inter-frame
   * seeking which can produce blurry results.
   */
  private mapTimeToInputFps(timeSec: number, inputMeta: VideoMetadata): number {
    // Snap to the nearest input frame boundary
    const inputFrameIndex = Math.round(timeSec * inputMeta.frameRate);
    const snappedTime = inputFrameIndex / inputMeta.frameRate;
    // Clamp to valid range
    return Math.min(snappedTime, inputMeta.duration);
  }

  // ─── Private: Utilities ──────────────────────────────────────────────

  /**
   * Check if all values in an array are within `tolerance` of each other.
   */
  private allClose(values: number[], tolerance: number): boolean {
    if (values.length <= 1) return true;
    const min = Math.min(...values);
    const max = Math.max(...values);
    return max - min <= tolerance;
  }

  /**
   * Return a sorted array of unique values (rounded to 2 decimals).
   */
  private uniqueSorted(values: number[]): number[] {
    const rounded = values.map((v) => Math.round(v * 100) / 100);
    return [...new Set(rounded)].sort((a, b) => a - b);
  }

  /**
   * Ensure a dimension is even (round up if odd).
   */
  private ensureEven(n: number): number {
    return n % 2 === 0 ? n : n + 1;
  }
}
