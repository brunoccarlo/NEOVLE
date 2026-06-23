import { describe, it, expect } from 'vitest';
import { calculatePitchPixels, calculateEffectiveResolution } from '@/types';

// ─── calculatePitchPixels ─────────────────────────────────────────────────
//
// Formula: pitchPixels = (25.4 / lpi) / (physicalWidthMm / panelWidth)
//                       = panelWidth * 25.4 / (lpi * physicalWidthMm)

describe('calculatePitchPixels', () => {
  it.each([
    // [lpi, physicalWidthMm, panelWidthPx, expectedPitch]
    // Manual calculations: pitch = panelWidth * 25.4 / (lpi * physicalWidthMm)
    [35,  1218, 3840,  3840 * 25.4 / (35 * 1218)],  // Samsung 55" 4K ~2.29 px
    [40,  1218, 3840,  3840 * 25.4 / (40 * 1218)],  // 40 LPI
    [30,  1441, 3840,  3840 * 25.4 / (30 * 1441)],  // Large format
    [25,  1218, 3840,  3840 * 25.4 / (25 * 1218)],  // 25 LPI ~3.21 px
    [35,  1218, 1920,  1920 * 25.4 / (35 * 1218)],  // 2K panel with same optics
    [50,   600,  800,   800 * 25.4 / (50 *  600)],  // small display
    [20,  1218, 3840,  3840 * 25.4 / (20 * 1218)],  // low LPI → wider pitch
  ] as [number, number, number, number][])(
    'calculatePitchPixels(%i lpi, %i mm, %i px) ≈ %.4f px',
    (lpi, physicalWidthMm, panelWidthPx, expected) => {
      const result = calculatePitchPixels(lpi, physicalWidthMm, panelWidthPx);
      expect(result).toBeCloseTo(expected, 4);
    }
  );

  it('returns a positive number for all valid inputs', () => {
    expect(calculatePitchPixels(35, 1218, 3840)).toBeGreaterThan(0);
  });

  it('pitch increases when LPI decreases (fewer lenticules per inch = wider pitch)', () => {
    const pitch20 = calculatePitchPixels(20, 1218, 3840);
    const pitch40 = calculatePitchPixels(40, 1218, 3840);
    expect(pitch20).toBeGreaterThan(pitch40);
  });

  it('pitch increases when panel width increases for same physical size', () => {
    const pitch2k = calculatePitchPixels(35, 1218, 1920);
    const pitch4k = calculatePitchPixels(35, 1218, 3840);
    expect(pitch4k).toBeGreaterThan(pitch2k);
  });

  it('pitch decreases when physical panel is wider (same pixel count and LPI)', () => {
    const pitchSmall = calculatePitchPixels(35, 600, 3840);  // smaller physical panel
    const pitchLarge = calculatePitchPixels(35, 1218, 3840); // larger physical panel
    // Larger physical panel → each pixel is bigger → fewer pixels per lenticule → smaller pitch in px
    // Formula: pitchPx = panelWidth * 25.4 / (lpi * physicalWidthMm)
    // 600mm → 3840 * 25.4 / (35 * 600) ≈ 4.64 px
    // 1218mm → 3840 * 25.4 / (35 * 1218) ≈ 2.29 px
    expect(pitchSmall).toBeGreaterThan(pitchLarge);
  });


  it('returns Infinity when lpi=0 (degenerate case)', () => {
    // 25.4 / 0 = Infinity
    expect(calculatePitchPixels(0, 1218, 3840)).toBe(Infinity);
  });

  it('returns Infinity when physicalWidthMm=0 (degenerate case)', () => {
    // panelWidth / 0 → Infinity
    expect(calculatePitchPixels(35, 0, 3840)).toBe(Infinity);
  });
});

// ─── calculateEffectiveResolution ────────────────────────────────────────
//
// Formula from source:
//   lenticules = panelWidth / pitchPixels
//   columnsPerView = pitchPixels / numViews
//   result = floor(lenticules * columnsPerView)
//          = floor((panelWidth / pitchPixels) * (pitchPixels / numViews))
//          = floor(panelWidth / numViews)

describe('calculateEffectiveResolution', () => {
  it.each([
    // [panelWidthPx, pitchPixels, numViews, expectedEffectiveWidth]
    // Simplified formula: floor(panelWidth / numViews)
    [3840, 2.29, 3, Math.floor(3840 / 3)],   // 1280
    [3840, 2.00, 4, Math.floor(3840 / 4)],   // 960
    [1920, 1.14, 2, Math.floor(1920 / 2)],   // 960
    [3840, 3.21, 6, Math.floor(3840 / 6)],   // 640
    [3840, 2.29, 2, Math.floor(3840 / 2)],   // 1920
  ] as [number, number, number, number][])(
    'calculateEffectiveResolution(%i px, pitch=%.2f, %i views) = %i',
    (panelWidth, pitch, numViews, expected) => {
      const result = calculateEffectiveResolution(panelWidth, pitch, numViews);
      expect(result).toBe(expected);
    }
  );

  it('returns a positive number for valid inputs', () => {
    expect(calculateEffectiveResolution(3840, 2.29, 3)).toBeGreaterThan(0);
  });

  it('decreases as numViews increases (more views = less resolution per view)', () => {
    const res3 = calculateEffectiveResolution(3840, 2.29, 3);
    const res6 = calculateEffectiveResolution(3840, 2.29, 6);
    expect(res3).toBeGreaterThan(res6);
  });

  it('increases as panelWidth increases', () => {
    const res2k = calculateEffectiveResolution(1920, 2.29, 3);
    const res4k = calculateEffectiveResolution(3840, 2.29, 3);
    expect(res4k).toBeGreaterThan(res2k);
  });

  it('is consistent regardless of pitch value (pitch cancels out in formula)', () => {
    // floor(panelWidth / numViews) is independent of pitch
    const res1 = calculateEffectiveResolution(3840, 2.0, 3);
    const res2 = calculateEffectiveResolution(3840, 5.0, 3);
    expect(res1).toBe(res2);
    expect(res1).toBe(Math.floor(3840 / 3));
  });
});
