/**
 * Pipeline — Public API
 *
 * Re-exports all pipeline modules and types for convenient consumption.
 *
 * Usage:
 *   import { VideoDecoder, SyncProcessor, InterlaceProcessor, VideoEncoder, FrameValidator } from '@/pipeline';
 *   import type { VideoMetadata, SyncStrategy, EncodeConfig } from '@/pipeline';
 */

// ── Modules ────────────────────────────────────────────────────────────
export { VideoDecoder } from './VideoDecoder';
export { SyncProcessor } from './SyncProcessor';
export { InterlaceProcessor } from './InterlaceProcessor';
export { LenticularVideoEncoder as VideoEncoder, QUALITY_WARNINGS } from './VideoEncoder';
export { FrameValidator } from './FrameValidator';

// ── Types ──────────────────────────────────────────────────────────────
export type {
  VideoMetadata,
  SyncAnalysis,
  SyncStrategy,
  SyncWarning,
  Resolution,
  TrimMode,
  ScaleMode,
  ProcessingProgress,
  EncodeMethod,
  WebCodecsCodec,
  FFmpegCodec,
  EncodeConfig,
  EncodeProgress,
  ValidationResult,
  QualityWarning,
  WarningSeverity,
  ILenticularRenderer,
} from './types';
