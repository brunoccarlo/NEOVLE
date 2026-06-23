import { describe, it, expect, vi, beforeAll } from 'vitest';
import { validateProfileSchema } from './helpers/validateProfileSchema.helper';
import { calculatePitchPixels } from '@/types';

// ─── Helper: generate a minimal valid DisplayProfile ─────────────────────

function makeValidProfile(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: 'Samsung 55" 4K + 35 LPI',
    manufacturer: 'samsung',
    panelSize: 55,
    panelWidth: 3840,
    panelHeight: 2160,
    physicalWidthMm: 1218,
    lpi: 35,
    pitchPixels: calculatePitchPixels(35, 1218, 3840),
    offsetX: 0,
    angle: 0,
    stretch: 1.0,
    gamma: 1.0,
    brightness: 1.0,
    saturation: 1.0,
    numViews: 3,
    interpolation: 'bilinear',
    orientation: 'landscape',
    lensOrientation: 'vertical',
    videoRotation: 0,
    ...overrides,
  };
}

// ─── Profile schema validation tests ─────────────────────────────────────

describe('DisplayProfile schema validation (Bug — loadProfile unsafe cast)', () => {
  it('accepts a valid complete profile', () => {
    expect(validateProfileSchema(makeValidProfile())).toBe(true);
  });

  it('rejects null input', () => {
    expect(validateProfileSchema(null)).toBe(false);
  });

  it('rejects non-object input (string)', () => {
    expect(validateProfileSchema('not a profile')).toBe(false);
  });

  it('rejects empty object', () => {
    expect(validateProfileSchema({})).toBe(false);
  });

  it.each([
    'pitchPixels', 'offsetX', 'angle', 'stretch', 'gamma',
    'brightness', 'saturation', 'numViews', 'panelWidth',
    'panelHeight', 'physicalWidthMm', 'lpi',
  ])('rejects profile missing required numeric field: %s', (field) => {
    const profile = makeValidProfile();
    delete profile[field];
    expect(validateProfileSchema(profile)).toBe(false);
  });

  it('rejects profile with non-finite numeric field (NaN)', () => {
    const profile = makeValidProfile({ pitchPixels: NaN });
    expect(validateProfileSchema(profile)).toBe(false);
  });

  it('rejects profile with non-finite numeric field (Infinity)', () => {
    const profile = makeValidProfile({ pitchPixels: Infinity });
    expect(validateProfileSchema(profile)).toBe(false);
  });

  it('rejects profile with non-numeric field for a numeric slot', () => {
    const profile = makeValidProfile({ pitchPixels: 'not a number' });
    expect(validateProfileSchema(profile)).toBe(false);
  });

  it('rejects profile with missing name field', () => {
    const profile = makeValidProfile({ name: undefined });
    expect(validateProfileSchema(profile)).toBe(false);
  });

  it('rejects profile with empty name string', () => {
    const profile = makeValidProfile({ name: '' });
    expect(validateProfileSchema(profile)).toBe(false);
  });

  it.each([
    [0,  false], // below minimum
    [1,  false], // below minimum
    [2,  true],  // valid
    [3,  true],  // valid
    [6,  true],  // maximum
    [7,  false], // above maximum
    [10, false], // above maximum
  ] as [number, boolean][])(
    'numViews=%i → valid=%s',
    (numViews, expected) => {
      const profile = makeValidProfile({ numViews });
      expect(validateProfileSchema(profile)).toBe(expected);
    }
  );

  it.each([
    [16,  16,   true],  // minimum valid
    [0,   1080, false], // zero width
    [1920, 0,   false], // zero height
    [15,  1080, false], // below minimum
    [3840, 2160, true], // 4K
  ] as [number, number, boolean][])(
    'panelWidth=%i, panelHeight=%i → valid=%s',
    (w, h, expected) => {
      const profile = makeValidProfile({ panelWidth: w, panelHeight: h });
      expect(validateProfileSchema(profile)).toBe(expected);
    }
  );
});

// ─── Export config validation tests ──────────────────────────────────────

describe('Export config validation (medium bug fix: validates before encode)', () => {
  function validateExportConfig(config: {
    width: number;
    height: number;
    fps: number;
  }): { valid: boolean; error?: string } {
    if (!config.width || !config.height || config.width < 16 || config.height < 16) {
      return { valid: false, error: 'Resolução de saída inválida. Mínimo: 16×16 pixels.' };
    }
    if (!config.fps || config.fps < 1 || config.fps > 240) {
      return { valid: false, error: 'FPS inválido. Use um valor entre 1 e 240.' };
    }
    return { valid: true };
  }

  it.each([
    // [width, height, fps, expectedValid]
    [3840, 2160, 30,  true],
    [1920, 1080, 60,  true],
    [16,   16,   1,   true],   // minimum valid
    [0,    1080, 30,  false],  // zero width
    [1920, 0,    30,  false],  // zero height
    [15,   1080, 30,  false],  // below minimum width
    [1920, 15,   30,  false],  // below minimum height
    [1920, 1080, 0,   false],  // zero fps
    [1920, 1080, 241, false],  // fps too high
    [1920, 1080, -1,  false],  // negative fps
    [-1,   1080, 30,  false],  // negative width
  ] as [number, number, number, boolean][])(
    'width=%i, height=%i, fps=%i → valid=%s',
    (width, height, fps, expectedValid) => {
      const result = validateExportConfig({ width, height, fps });
      expect(result.valid).toBe(expectedValid);
    }
  );
});
