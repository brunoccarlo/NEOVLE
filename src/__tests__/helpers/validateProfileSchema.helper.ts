/**
 * Shared profile schema validation helper.
 * Used by DisplayProfilePanel.tsx and tests.
 *
 * Extracted here to avoid importing React in test files.
 */
import type { DisplayProfile } from '@/types';

export function validateProfileSchema(obj: unknown): obj is DisplayProfile {
  if (!obj || typeof obj !== 'object') return false;
  const p = obj as Record<string, unknown>;
  const requiredNumbers = [
    'pitchPixels', 'offsetX', 'angle', 'stretch', 'gamma',
    'brightness', 'saturation', 'numViews', 'panelWidth',
    'panelHeight', 'physicalWidthMm', 'lpi',
  ];
  for (const field of requiredNumbers) {
    if (typeof p[field] !== 'number' || !isFinite(p[field] as number)) {
      return false;
    }
  }
  if (typeof p['name'] !== 'string' || !p['name']) return false;
  if ((p['numViews'] as number) < 2 || (p['numViews'] as number) > 6) return false;
  if ((p['panelWidth'] as number) < 16 || (p['panelHeight'] as number) < 16) return false;
  return true;
}
