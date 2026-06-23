/**
 * Pipeline Types
 *
 * Central type definitions for the lenticular video processing pipeline.
 * All pipeline modules import their types from this file to ensure consistency.
 */

// ─── Video Metadata ──────────────────────────────────────────────────────────

/** Metadata extracted from a decoded video file. */
export interface VideoMetadata {
  /** Total duration of the video in seconds. */
  duration: number;
  /** Detected or assumed frame rate (frames per second). */
  frameRate: number;
  /** Native width of the video in pixels. */
  width: number;
  /** Native height of the video in pixels. */
  height: number;
  /** Total number of frames (duration × frameRate, rounded). */
  frameCount: number;
  /** Codec string reported by the browser (e.g. 'avc1.42E01E'). May be empty. */
  codec: string;
}

// ─── Sync Analysis & Strategy ────────────────────────────────────────────────

/** Severity levels for sync mismatch warnings. */
export type WarningSeverity = 'info' | 'warning' | 'error';

/** A single mismatch warning produced during sync analysis. */
export interface SyncWarning {
  /** Which aspect is mismatched. */
  field: 'fps' | 'duration' | 'resolution' | 'codec';
  /** Human-readable description of the issue. */
  message: string;
  /** How severe the mismatch is. */
  severity: WarningSeverity;
}

/** Resolution descriptor. */
export interface Resolution {
  width: number;
  height: number;
}

/** Result of analyzing multiple video streams for synchronization. */
export interface SyncAnalysis {
  /** True if all videos share the same frame rate. */
  fpsMatch: boolean;
  /** True if all videos have the same duration (within tolerance). */
  durationMatch: boolean;
  /** True if all videos have the same resolution. */
  resolutionMatch: boolean;
  /** Collected mismatch warnings. */
  warnings: SyncWarning[];
  /** Recommended common frame rate (highest common or max). */
  commonFps: number;
  /** Recommended common duration in seconds. */
  commonDuration: number;
  /** Recommended common resolution. */
  commonResolution: Resolution;
}

/** How to handle videos shorter than the target duration. */
export type TrimMode = 'trim-to-shortest' | 'loop-shorter' | 'pad-black';

/** How to scale videos to the target resolution. */
export type ScaleMode = 'cover' | 'contain' | 'stretch';

/** Strategy computed by SyncProcessor for aligning all video streams. */
export interface SyncStrategy {
  /** Target output frame rate. */
  targetFps: number;
  /** Target output duration in seconds. */
  targetDuration: number;
  /** Target output resolution. */
  targetResolution: Resolution;
  /** How to handle duration mismatches. */
  trimMode: TrimMode;
  /** How to handle resolution mismatches. */
  scaleMode: ScaleMode;
}

// ─── Processing Progress ────────────────────────────────────────────────────

/** Progress information emitted during interlace processing. */
export interface ProcessingProgress {
  /** 0-based index of the frame currently being processed. */
  currentFrame: number;
  /** Total number of frames to process. */
  totalFrames: number;
  /** Current processing speed in frames per second. */
  fps: number;
  /** Milliseconds elapsed since processing started. */
  elapsedMs: number;
  /** Estimated milliseconds remaining. */
  estimatedRemainingMs: number;
  /** Completion percentage (0–100). */
  percentage: number;
}

// ─── Encode Configuration ───────────────────────────────────────────────────

/** Supported export methods. */
export type EncodeMethod = 'webcodecs' | 'ffmpeg-wasm' | 'png-sequence';

/** Codec choices for WebCodecs export. */
export type WebCodecsCodec = 'h264' | 'vp9';

/** Codec choices for FFmpeg WASM export. */
export type FFmpegCodec = 'prores' | 'h265' | 'dnxhr' | 'h264';

/** Configuration for the video encoder. */
export interface EncodeConfig {
  /** Which export method to use. */
  method: EncodeMethod;
  /**
   * Codec selection. Interpretation depends on `method`:
   * - webcodecs: WebCodecsCodec
   * - ffmpeg-wasm: FFmpegCodec
   * - png-sequence: ignored
   */
  codec?: WebCodecsCodec | FFmpegCodec;
  /**
   * Quality factor from 0 (lowest) to 1 (highest).
   * Mapped to bitrate for WebCodecs, CRF for FFmpeg.
   */
  quality?: number;
  /** Output width in pixels. */
  width: number;
  /** Output height in pixels. */
  height: number;
  /** Output frame rate. */
  fps: number;
  /** Target bitrate in bits/sec. If omitted, derived from quality. */
  bitrate?: number;
}

/** Progress callback for encoding. */
export interface EncodeProgress {
  /** Number of frames encoded so far. */
  framesEncoded: number;
  /** Total frames to encode (-1 if unknown). */
  totalFrames: number;
  /** Completion percentage (0–100), -1 if unknown. */
  percentage: number;
}

// ─── Validation ─────────────────────────────────────────────────────────────

/** Result of a validation check. */
export interface ValidationResult {
  /** Whether all checks passed. */
  valid: boolean;
  /** Hard errors that must be fixed. */
  errors: string[];
  /** Non-blocking warnings. */
  warnings: string[];
}

// ─── Quality Warnings ───────────────────────────────────────────────────────

/** Quality warning entry for a specific codec / method. */
export interface QualityWarning {
  /** Short label for the codec or method. */
  codec: string;
  /** Severity of the quality concern. */
  severity: WarningSeverity;
  /** Human-readable explanation. */
  message: string;
}

// ─── Lenticular Renderer Interface ──────────────────────────────────────────

/**
 * Minimal interface that the InterlaceProcessor expects from the
 * WebGL-based LenticularRenderer. The actual renderer is implemented
 * elsewhere; this interface decouples the pipeline from it.
 */
export interface ILenticularRenderer {
  /** Upload a view texture for the given view index (0-based). */
  updateViewTexture(viewIndex: number, source: TexImageSource): void;
  /** Render the interlaced output and flush. */
  renderFrame(): void;
  /** Read pixels back as ImageData */
  readPixels(): ImageData;
  /** Number of lenticular views (strips) configured. */
  readonly viewCount: number;
}
