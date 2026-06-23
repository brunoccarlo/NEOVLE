import { describe, it, expect, beforeEach } from 'vitest';
import { FrameValidator } from '@/pipeline/FrameValidator';
import type { VideoMetadata } from '@/pipeline/types';

// ─── Test data factories ──────────────────────────────────────────────────

function makeVideoMeta(overrides: Partial<VideoMetadata> = {}): VideoMetadata {
  return {
    duration: 10.0,
    frameRate: 30,
    width: 1920,
    height: 1080,
    frameCount: 300,
    codec: 'avc1',
    ...overrides,
  };
}

function makeImageData(w: number, h: number, fill: [number, number, number, number] = [128, 64, 32, 255]): ImageData {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i]   = fill[0];
    data[i+1] = fill[1];
    data[i+2] = fill[2];
    data[i+3] = fill[3];
  }
  return { data, width: w, height: h, colorSpace: 'srgb' } as ImageData;
}

// ─── FrameValidator.validateInputs ───────────────────────────────────────

describe('FrameValidator.validateInputs', () => {
  let validator: FrameValidator;

  beforeEach(() => {
    validator = new FrameValidator();
  });

  it('should fail with empty input array', () => {
    const result = validator.validateInputs([]);
    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it('should fail with only 1 video (need at least 2)', () => {
    const result = validator.validateInputs([makeVideoMeta()]);
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.toLowerCase().includes('least 2') || e.includes('2'))).toBe(true);
  });

  it('should pass with 2 matching videos', () => {
    const result = validator.validateInputs([makeVideoMeta(), makeVideoMeta()]);
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it('should pass with up to 6 videos (MAX_VIEWS)', () => {
    const videos = Array.from({ length: 6 }, () => makeVideoMeta());
    const result = validator.validateInputs(videos);
    expect(result.valid).toBe(true);
  });

  it('should fail with 7 videos (exceeds MAX_VIEWS=6)', () => {
    const videos = Array.from({ length: 7 }, () => makeVideoMeta());
    const result = validator.validateInputs(videos);
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => /maximum of 6|6 video/i.test(e))).toBe(true);
  });

  it('should add a warning (not error) when videos have different resolutions', () => {
    const result = validator.validateInputs([
      makeVideoMeta({ width: 1920, height: 1080 }),
      makeVideoMeta({ width: 3840, height: 2160 }),
    ]);
    // Resolution mismatch should be a warning, not a hard error
    expect(result.warnings.length).toBeGreaterThan(0);
    // Should still be valid (it's a warning, not an error)
    expect(result.valid).toBe(true);
  });

  it('should fail when a video has zero duration', () => {
    const result = validator.validateInputs([
      makeVideoMeta({ duration: 0 }),
      makeVideoMeta(),
    ]);
    expect(result.valid).toBe(false);
  });

  it('should fail when a video has very short duration (< MIN_DURATION=0.1s)', () => {
    const result = validator.validateInputs([
      makeVideoMeta({ duration: 0.05 }),
      makeVideoMeta(),
    ]);
    expect(result.valid).toBe(false);
  });

  it('should fail when a video has zero width', () => {
    const result = validator.validateInputs([
      makeVideoMeta({ width: 0, height: 1080 }),
      makeVideoMeta(),
    ]);
    expect(result.valid).toBe(false);
  });

  it('should fail when a video has width below minimum (16px)', () => {
    const result = validator.validateInputs([
      makeVideoMeta({ width: 8, height: 16 }),
      makeVideoMeta(),
    ]);
    expect(result.valid).toBe(false);
  });

  it('should fail when a video has negative frameRate', () => {
    const result = validator.validateInputs([
      makeVideoMeta({ frameRate: -1 }),
      makeVideoMeta(),
    ]);
    expect(result.valid).toBe(false);
  });

  it('should fail when a video has zero frameCount', () => {
    const result = validator.validateInputs([
      makeVideoMeta({ frameCount: 0 }),
      makeVideoMeta(),
    ]);
    expect(result.valid).toBe(false);
  });

  it('should add a warning for fps mismatch (not an error)', () => {
    const result = validator.validateInputs([
      makeVideoMeta({ frameRate: 24 }),
      makeVideoMeta({ frameRate: 60 }),
    ]);
    expect(result.warnings.some(w => /frame rate|fps/i.test(w))).toBe(true);
    // fps mismatch alone should not make invalid — that's for the SyncProcessor
    // to handle; FrameValidator treats it as a warning
    expect(result.valid).toBe(true);
  });
});

// ─── FrameValidator.validateFrame ────────────────────────────────────────

describe('FrameValidator.validateFrame', () => {
  let validator: FrameValidator;

  beforeEach(() => {
    validator = new FrameValidator();
  });

  it('should pass for a frame matching expected dimensions with normal content', () => {
    const frame = makeImageData(1920, 1080, [128, 64, 200, 255]);
    const result = validator.validateFrame(frame, 1920, 1080);
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it('should fail when frame dimensions do not match expected', () => {
    const frame = makeImageData(640, 480, [128, 64, 200, 255]);
    const result = validator.validateFrame(frame, 1920, 1080);
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => /640|480|1920|1080/.test(e))).toBe(true);
  });

  it('should add a warning (not error) for all-black frame', () => {
    const frame = makeImageData(64, 64, [0, 0, 0, 255]);
    const result = validator.validateFrame(frame, 64, 64);
    // All-black in validateFrame is a warning, not an error
    expect(result.valid).toBe(true);
    expect(result.warnings.some(w => /black/i.test(w))).toBe(true);
  });

  it('should add a warning (not error) for all-white frame', () => {
    const frame = makeImageData(64, 64, [255, 255, 255, 255]);
    const result = validator.validateFrame(frame, 64, 64);
    // All-white in validateFrame is a warning, not an error
    expect(result.valid).toBe(true);
    expect(result.warnings.some(w => /white/i.test(w))).toBe(true);
  });
});

// ─── FrameValidator.validateOutputSequence ───────────────────────────────

describe('FrameValidator.validateOutputSequence', () => {
  let validator: FrameValidator;

  beforeEach(() => {
    validator = new FrameValidator();
  });

  it('should fail with empty sequence', () => {
    const result = validator.validateOutputSequence([]);
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => /empty/i.test(e))).toBe(true);
  });

  it('should pass with valid frames of consistent size', () => {
    const frames = Array.from({ length: 5 }, () => makeImageData(1920, 1080, [128, 64, 200, 255]));
    const result = validator.validateOutputSequence(frames);
    expect(result.valid).toBe(true);
  });

  it('should fail when frames have inconsistent dimensions', () => {
    const frames = [
      makeImageData(1920, 1080, [128, 64, 200, 255]),
      makeImageData(3840, 2160, [128, 64, 200, 255]), // different size
    ];
    const result = validator.validateOutputSequence(frames);
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => /dimension|differ/i.test(e))).toBe(true);
  });

  it('should flag all-black sequence as an error (likely rendering failure)', () => {
    const frames = Array.from({ length: 10 }, () => makeImageData(32, 32, [0, 0, 0, 255]));
    const result = validator.validateOutputSequence(frames);
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => /black|rendering failure/i.test(e))).toBe(true);
  });

  it('should flag all-white sequence as an error (likely rendering failure)', () => {
    const frames = Array.from({ length: 5 }, () => makeImageData(32, 32, [255, 255, 255, 255]));
    const result = validator.validateOutputSequence(frames);
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => /white|rendering failure/i.test(e))).toBe(true);
  });

  it('should pass with a mixed sequence (some black frames are ok)', () => {
    // 1 black frame out of 10 is just a warning
    const frames = [
      makeImageData(32, 32, [0, 0, 0, 255]),  // black
      ...Array.from({ length: 9 }, () => makeImageData(32, 32, [128, 64, 200, 255])),
    ];
    const result = validator.validateOutputSequence(frames);
    // Should still be valid with only a warning
    expect(result.valid).toBe(true);
    expect(result.warnings.some(w => /black/i.test(w))).toBe(true);
  });
});
