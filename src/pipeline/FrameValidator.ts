/**
 * FrameValidator
 *
 * Validates video inputs and output frame sequences to catch problems
 * early — before spending time on a full interlace + encode pipeline.
 *
 * Two main validation passes:
 *   1. validateInputs()       — Check that all input videos are compatible
 *   2. validateOutputSequence() — Check that rendered frames are consistent
 *
 * Usage:
 *   const validator = new FrameValidator();
 *   const inputResult = validator.validateInputs(metadatas);
 *   if (!inputResult.valid) { /* show errors * / }
 */

import type { VideoMetadata, ValidationResult } from './types';

/** Minimum supported dimension in pixels. */
const MIN_DIMENSION = 16;

/** Maximum supported dimension in pixels (8K). */
const MAX_DIMENSION = 8192;

/** Maximum number of views supported. */
const MAX_VIEWS = 6;

/** Minimum number of views required. */
const MIN_VIEWS = 2;

/** Minimum video duration in seconds. */
const MIN_DURATION = 0.1;

/** Minimum acceptable frame rate. */
const MIN_FPS = 1;

/** Maximum acceptable frame rate. */
const MAX_FPS = 240;

export class FrameValidator {
  // ─── Input Validation ────────────────────────────────────────────────

  /**
   * Validate an array of video metadata entries before processing.
   *
   * Checks:
   * - Number of inputs (2–6 views)
   * - Valid dimensions for each video
   * - Valid frame rate for each video
   * - Valid duration for each video
   * - Matching dimensions across all videos
   * - Matching frame counts across all videos
   * - No zero or negative values
   */
  validateInputs(videos: VideoMetadata[]): ValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];

    // ── View count ────────────────────────────────────────────────
    if (videos.length < MIN_VIEWS) {
      errors.push(
        `At least ${MIN_VIEWS} video views are required for lenticular interlacing. ` +
        `Got ${videos.length}.`
      );
    }
    if (videos.length > MAX_VIEWS) {
      errors.push(
        `A maximum of ${MAX_VIEWS} video views are supported. Got ${videos.length}.`
      );
    }

    // ── Per-video checks ──────────────────────────────────────────
    videos.forEach((video, index) => {
      const label = `Video ${index + 1}`;

      // Dimensions
      if (video.width < MIN_DIMENSION || video.height < MIN_DIMENSION) {
        errors.push(
          `${label}: Dimensions too small (${video.width}×${video.height}). ` +
          `Minimum is ${MIN_DIMENSION}×${MIN_DIMENSION}.`
        );
      }
      if (video.width > MAX_DIMENSION || video.height > MAX_DIMENSION) {
        errors.push(
          `${label}: Dimensions too large (${video.width}×${video.height}). ` +
          `Maximum is ${MAX_DIMENSION}×${MAX_DIMENSION}.`
        );
      }
      if (video.width <= 0 || video.height <= 0) {
        errors.push(`${label}: Invalid dimensions (${video.width}×${video.height}).`);
      }

      // Frame rate
      if (video.frameRate < MIN_FPS) {
        errors.push(
          `${label}: Frame rate too low (${video.frameRate} fps). Minimum is ${MIN_FPS}.`
        );
      }
      if (video.frameRate > MAX_FPS) {
        warnings.push(
          `${label}: Very high frame rate (${video.frameRate} fps). ` +
          `Processing may be slow.`
        );
      }
      if (!Number.isFinite(video.frameRate) || video.frameRate <= 0) {
        errors.push(`${label}: Invalid frame rate (${video.frameRate}).`);
      }

      // Duration
      if (video.duration < MIN_DURATION) {
        errors.push(
          `${label}: Duration too short (${video.duration}s). ` +
          `Minimum is ${MIN_DURATION}s.`
        );
      }
      if (!Number.isFinite(video.duration) || video.duration <= 0) {
        errors.push(`${label}: Invalid duration (${video.duration}).`);
      }

      // Frame count
      if (video.frameCount <= 0) {
        errors.push(`${label}: Invalid frame count (${video.frameCount}).`);
      }
    });

    // ── Cross-video checks (only if we have 2+) ──────────────────
    if (videos.length >= 2) {
      const reference = videos[0];

      // Dimension consistency
      const dimensionsMismatch = videos.some(
        (v) => v.width !== reference.width || v.height !== reference.height
      );
      if (dimensionsMismatch) {
        const dims = videos
          .map((v, i) => `Video ${i + 1}: ${v.width}×${v.height}`)
          .join(', ');
        warnings.push(
          `Dimensions differ across inputs (${dims}). ` +
          `Videos will be scaled to a common resolution during processing.`
        );
      }

      // Frame count consistency
      const frameCounts = videos.map((v) => v.frameCount);
      const minFrames = Math.min(...frameCounts);
      const maxFrames = Math.max(...frameCounts);
      if (maxFrames - minFrames > 1) {
        warnings.push(
          `Frame counts differ: ${frameCounts.join(', ')}. ` +
          `The sync processor will align these.`
        );
      }

      // FPS consistency
      const fpsValues = videos.map((v) => v.frameRate);
      const uniqueFps = new Set(fpsValues.map((f) => Math.round(f * 100)));
      if (uniqueFps.size > 1) {
        warnings.push(
          `Frame rates differ: ${fpsValues.map((f) => f + ' fps').join(', ')}. ` +
          `The sync processor will resample to a common rate.`
        );
      }

      // Aspect ratio check
      const aspectRatios = videos.map((v) =>
        Math.round((v.width / v.height) * 1000) / 1000
      );
      const uniqueAR = new Set(aspectRatios);
      if (uniqueAR.size > 1) {
        warnings.push(
          `Aspect ratios differ. Some views may be cropped or letterboxed ` +
          `depending on the scale mode.`
        );
      }
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings,
    };
  }

  // ─── Output Validation ───────────────────────────────────────────────

  /**
   * Validate a sequence of rendered output frames for consistency.
   *
   * Checks:
   * - At least one frame exists
   * - All frames have the same dimensions
   * - No corrupted frames (all-zero data, NaN values)
   * - Reasonable data range (not all white, not all black for every frame)
   */
  validateOutputSequence(frames: ImageData[]): ValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];

    if (frames.length === 0) {
      errors.push('Output sequence is empty — no frames were rendered.');
      return { valid: false, errors, warnings };
    }

    const referenceWidth = frames[0].width;
    const referenceHeight = frames[0].height;

    let allBlackCount = 0;
    let allWhiteCount = 0;

    for (let i = 0; i < frames.length; i++) {
      const frame = frames[i];
      const label = `Frame ${i}`;

      // ── Dimension consistency ─────────────────────────────────
      if (frame.width !== referenceWidth || frame.height !== referenceHeight) {
        errors.push(
          `${label}: Dimensions ${frame.width}×${frame.height} differ from ` +
          `expected ${referenceWidth}×${referenceHeight}.`
        );
      }

      // ── Corruption detection ──────────────────────────────────
      const analysis = this.analyzeFrameData(frame.data);

      if (analysis.hasNaN) {
        errors.push(`${label}: Contains NaN pixel values — frame is corrupted.`);
      }

      if (analysis.allZero) {
        allBlackCount++;
      }

      if (analysis.allMax) {
        allWhiteCount++;
      }
    }

    // ── Sequence-level checks ──────────────────────────────────
    if (allBlackCount === frames.length) {
      errors.push(
        'All output frames are completely black. ' +
        'This likely indicates a rendering failure.'
      );
    } else if (allBlackCount > 0) {
      warnings.push(
        `${allBlackCount} of ${frames.length} frames are completely black. ` +
        `This may indicate missing input frames or a sync issue.`
      );
    }

    if (allWhiteCount === frames.length) {
      errors.push(
        'All output frames are completely white. ' +
        'This likely indicates a rendering failure.'
      );
    } else if (allWhiteCount > frames.length * 0.5) {
      warnings.push(
        `${allWhiteCount} of ${frames.length} frames are completely white. ` +
        `This may indicate an issue with texture uploads.`
      );
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings,
    };
  }

  // ─── Single Frame Validation ─────────────────────────────────────────

  /**
   * Quick check that a single frame looks valid.
   * Useful for spot-checking during processing without buffering all frames.
   */
  validateFrame(frame: ImageData, expectedWidth: number, expectedHeight: number): ValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];

    if (frame.width !== expectedWidth || frame.height !== expectedHeight) {
      errors.push(
        `Frame dimensions ${frame.width}×${frame.height} don't match ` +
        `expected ${expectedWidth}×${expectedHeight}.`
      );
    }

    const analysis = this.analyzeFrameData(frame.data);

    if (analysis.hasNaN) {
      errors.push('Frame contains NaN pixel values.');
    }

    if (analysis.allZero) {
      warnings.push('Frame is completely black.');
    }

    if (analysis.allMax) {
      warnings.push('Frame is completely white.');
    }

    return { valid: errors.length === 0, errors, warnings };
  }

  // ─── Private Helpers ─────────────────────────────────────────────────

  /**
   * Analyze raw pixel data for corruption indicators.
   * Samples a subset of pixels for performance (every 100th pixel).
   */
  private analyzeFrameData(data: Uint8ClampedArray): {
    hasNaN: boolean;
    allZero: boolean;
    allMax: boolean;
  } {
    let hasNaN = false;
    let allZero = true;
    let allMax = true;

    const step = Math.max(4, Math.floor(data.length / 400) * 4); // sample ~100 pixels

    for (let i = 0; i < data.length; i += step) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      // Skip alpha (i+3) for content analysis

      if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) {
        hasNaN = true;
      }

      if (r !== 0 || g !== 0 || b !== 0) {
        allZero = false;
      }

      if (r !== 255 || g !== 255 || b !== 255) {
        allMax = false;
      }

      // Early exit: if we've found non-zero AND non-max, no need to continue
      if (!allZero && !allMax && !hasNaN) {
        // Continue checking for NaN only
        if (i + step < data.length) continue;
        break;
      }
    }

    return { hasNaN, allZero, allMax };
  }
}
