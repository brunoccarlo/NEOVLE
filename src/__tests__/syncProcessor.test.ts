import { describe, it, expect, beforeEach } from 'vitest';
import { SyncProcessor } from '@/pipeline/SyncProcessor';
import type { VideoMetadata } from '@/pipeline/types';

// ─── Test data factories ──────────────────────────────────────────────────

function makeVideo(overrides: Partial<VideoMetadata> = {}): VideoMetadata {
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

// ─── SyncProcessor.analyze — FPS analysis ────────────────────────────────

describe('SyncProcessor.analyze — FPS', () => {
  let proc: SyncProcessor;

  beforeEach(() => {
    proc = new SyncProcessor();
  });

  it('should throw when given an empty array', () => {
    expect(() => proc.analyze([])).toThrow();
  });

  it('should NOT throw with exactly 1 video (single-video analysis)', () => {
    expect(() => proc.analyze([makeVideo()])).not.toThrow();
  });

  it('should return fpsMatch=true when all videos share the same fps', () => {
    const result = proc.analyze([makeVideo({ frameRate: 30 }), makeVideo({ frameRate: 30 })]);
    expect(result.fpsMatch).toBe(true);
    expect(result.warnings.filter(w => w.field === 'fps')).toHaveLength(0);
  });

  it('should return fpsMatch=false and add a fps warning when fps differs', () => {
    const result = proc.analyze([makeVideo({ frameRate: 24 }), makeVideo({ frameRate: 30 })]);
    expect(result.fpsMatch).toBe(false);
    expect(result.warnings.some(w => w.field === 'fps')).toBe(true);
  });

  it('should use the highest fps as commonFps when fps mismatch (60 snaps to 59.94)', () => {
    const result = proc.analyze([
      makeVideo({ frameRate: 24 }),
      makeVideo({ frameRate: 60 }),
    ]);
    // 60fps → snapToStandard(60) → |60-59.94|=0.06 < 0.1 → returns 59.94
    expect(result.commonFps).toBeCloseTo(59.94, 1);
  });

  it('should keep commonFps=29.97 when all videos are at 30fps (30 snaps to 29.97)', () => {
    const result = proc.analyze([makeVideo({ frameRate: 30 }), makeVideo({ frameRate: 30 })]);
    // snapToStandard(30) → |30-29.97|=0.03 < 0.1 → returns 29.97
    expect(result.commonFps).toBeCloseTo(29.97, 1);
  });

  // fps snapping parametrized tests
  // snapToStandard snaps within 0.1 of standard rates:
  // 23.976 → 23.976 (exact standard), 24 → 24,
  // 29.97 → 29.97 (exact standard), 30 → 29.97 (|30-29.97|=0.03 < 0.1),
  // 60 → 59.94 (|60-59.94|=0.06 < 0.1)
  it.each([
    [23.976, 23.976],
    [24.0,   24.0],
    [25.0,   25.0],
    [29.97,  29.97],
    [30.0,   29.97],  // 30 snaps to 29.97 (nearest standard within 0.1)
    [60.0,   59.94],  // 60 snaps to 59.94 (nearest standard within 0.1)
  ] as [number, number][])(  
    'fps=%.3f should snap to %.3f',
    (inputFps, expectedFps) => {
      const result = proc.analyze([makeVideo({ frameRate: inputFps }), makeVideo({ frameRate: inputFps })]);
      expect(result.commonFps).toBeCloseTo(expectedFps, 1);
    }
  );
});

// ─── SyncProcessor.analyze — Duration analysis ───────────────────────────

describe('SyncProcessor.analyze — Duration', () => {
  let proc: SyncProcessor;

  beforeEach(() => {
    proc = new SyncProcessor();
  });

  it('should return durationMatch=true when durations are within 0.1s tolerance', () => {
    const result = proc.analyze([
      makeVideo({ duration: 10.00 }),
      makeVideo({ duration: 10.05 }),
    ]);
    expect(result.durationMatch).toBe(true);
  });

  it('should return durationMatch=false when durations differ by more than tolerance', () => {
    const result = proc.analyze([
      makeVideo({ duration: 10.0 }),
      makeVideo({ duration: 12.0 }),
    ]);
    expect(result.durationMatch).toBe(false);
    expect(result.warnings.some(w => w.field === 'duration')).toBe(true);
  });

  it('should compute commonDuration as minimum across all videos', () => {
    const result = proc.analyze([
      makeVideo({ duration: 5.0 }),
      makeVideo({ duration: 10.0 }),
      makeVideo({ duration: 8.0 }),
    ]);
    expect(result.commonDuration).toBe(5.0);
  });

  it('should add an error-severity warning for large duration differences (>5s)', () => {
    const result = proc.analyze([
      makeVideo({ duration: 1.0 }),
      makeVideo({ duration: 10.0 }),
    ]);
    const durationWarnings = result.warnings.filter(w => w.field === 'duration');
    expect(durationWarnings.length).toBeGreaterThan(0);
    expect(durationWarnings[0].severity).toBe('error');
  });

  it('should add a warning-severity warning for medium differences (1-5s)', () => {
    const result = proc.analyze([
      makeVideo({ duration: 8.0 }),
      makeVideo({ duration: 10.0 }),
    ]);
    const durationWarnings = result.warnings.filter(w => w.field === 'duration');
    expect(durationWarnings.length).toBeGreaterThan(0);
    expect(durationWarnings[0].severity).toBe('warning');
  });
});

// ─── SyncProcessor.analyze — Resolution analysis ─────────────────────────

describe('SyncProcessor.analyze — Resolution', () => {
  let proc: SyncProcessor;

  beforeEach(() => {
    proc = new SyncProcessor();
  });

  it('should return resolutionMatch=false when video sizes differ', () => {
    const result = proc.analyze([
      makeVideo({ width: 1920, height: 1080 }),
      makeVideo({ width: 3840, height: 2160 }),
    ]);
    expect(result.resolutionMatch).toBe(false);
    expect(result.warnings.some(w => w.field === 'resolution')).toBe(true);
  });

  it('should return resolutionMatch=true when all videos share the same resolution', () => {
    const result = proc.analyze([makeVideo(), makeVideo()]);
    expect(result.resolutionMatch).toBe(true);
  });

  it('should set commonResolution to max dimensions (cover strategy)', () => {
    const result = proc.analyze([
      makeVideo({ width: 1920, height: 1080 }),
      makeVideo({ width: 3840, height: 2160 }),
    ]);
    expect(result.commonResolution.width).toBe(3840);
    expect(result.commonResolution.height).toBe(2160);
  });

  it('should return no warnings when all videos are identical', () => {
    const video = makeVideo();
    const result = proc.analyze([video, video, video]);
    // Only codec warnings are allowed (same codec = 1 unique codec = no codec warning)
    const nonCodecWarnings = result.warnings.filter(w => w.field !== 'codec');
    expect(nonCodecWarnings).toHaveLength(0);
    expect(result.fpsMatch).toBe(true);
    expect(result.durationMatch).toBe(true);
    expect(result.resolutionMatch).toBe(true);
  });
});

// ─── SyncProcessor.getRecommendation ─────────────────────────────────────

describe('SyncProcessor.getRecommendation', () => {
  let proc: SyncProcessor;

  beforeEach(() => {
    proc = new SyncProcessor();
  });

  it('should throw before analyze() is called', () => {
    expect(() => proc.getRecommendation()).toThrow();
  });

  it('should return a valid strategy after analyze()', () => {
    proc.analyze([makeVideo(), makeVideo()]);
    const strategy = proc.getRecommendation();
    expect(strategy).toBeDefined();
    expect(strategy.targetFps).toBeGreaterThan(0);
    expect(strategy.targetDuration).toBeGreaterThan(0);
    expect(strategy.targetResolution.width).toBeGreaterThan(0);
    expect(strategy.targetResolution.height).toBeGreaterThan(0);
  });

  it('should default to trim-to-shortest mode', () => {
    proc.analyze([
      makeVideo({ duration: 5.0 }),
      makeVideo({ duration: 10.0 }),
    ]);
    const strategy = proc.getRecommendation();
    expect(strategy.trimMode).toBe('trim-to-shortest');
  });

  it('should allow overriding trimMode via parameter', () => {
    proc.analyze([makeVideo(), makeVideo()]);
    const strategy = proc.getRecommendation({ trimMode: 'loop-shorter' });
    expect(strategy.trimMode).toBe('loop-shorter');
  });

  it('should allow overriding targetFps via parameter', () => {
    proc.analyze([makeVideo({ frameRate: 30 }), makeVideo({ frameRate: 30 })]);
    const strategy = proc.getRecommendation({ targetFps: 60 });
    expect(strategy.targetFps).toBe(60);
  });
});

// ─── SyncProcessor.getInputTimeForFrame ──────────────────────────────────

describe('SyncProcessor.getInputTimeForFrame', () => {
  let proc: SyncProcessor;

  beforeEach(() => {
    proc = new SyncProcessor();
    proc.analyze([makeVideo(), makeVideo()]);
  });

  const baseStrategy = {
    targetFps: 30,
    targetDuration: 10,
    targetResolution: { width: 1920, height: 1080 },
    trimMode: 'trim-to-shortest' as const,
    scaleMode: 'cover' as const,
  };

  it('should return 0 for frame 0', () => {
    const t = proc.getInputTimeForFrame(0, makeVideo(), baseStrategy);
    expect(t).toBe(0);
  });

  it('should return correct time for frame 30 at 30fps (= 1 second)', () => {
    const t = proc.getInputTimeForFrame(30, makeVideo(), baseStrategy);
    expect(t).toBeCloseTo(1.0, 5);
  });

  it('should return -1 for frame beyond video duration (trim-to-shortest)', () => {
    const shortVideo = makeVideo({ duration: 5.0 });
    // Frame 180 = 6 seconds, beyond the 5s clip
    const t = proc.getInputTimeForFrame(180, shortVideo, baseStrategy);
    expect(t).toBe(-1);
  });

  it('should loop frames when trimMode=loop-shorter and frame is beyond video duration', () => {
    const shortVideo = makeVideo({ duration: 5.0 });
    const loopStrategy = { ...baseStrategy, trimMode: 'loop-shorter' as const, targetDuration: 20 };
    // Frame 180 = 6 seconds → loops to 1 second (6 % 5 = 1)
    const t = proc.getInputTimeForFrame(180, shortVideo, loopStrategy);
    expect(t).toBeGreaterThanOrEqual(0);
    expect(t).toBeLessThan(shortVideo.duration);
    expect(t).toBeCloseTo(1.0, 1);
  });

  it('should NOT return -1 when frame is at exactly the end of the video', () => {
    // Frame 299 = 299/30 ≈ 9.967s — just within a 10s clip
    const t = proc.getInputTimeForFrame(299, makeVideo({ duration: 10 }), baseStrategy);
    expect(t).not.toBe(-1);
    expect(t).toBeGreaterThanOrEqual(0);
  });
});
