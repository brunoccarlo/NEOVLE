/**
 * @module webgl
 *
 * Barrel export for the lenticular rendering engine.
 *
 * @example
 * ```ts
 * import {
 *   LenticularRenderer,
 *   TestPatternGenerator,
 *   type InterlaceUniforms,
 *   type PatternMode,
 * } from '@/webgl';
 * ```
 */

export {
  LenticularRenderer,
  MAX_VIEWS,
  type TextureSource,
  type FilterMode,
  type InterlaceUniforms,
  type RendererState,
} from './LenticularRenderer';

export {
  TestPatternGenerator,
  type PatternMode,
  type TestPatternConfig,
} from './TestPatternGenerator';
