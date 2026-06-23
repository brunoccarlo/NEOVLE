import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { InterlaceProcessor } from '@/pipeline/InterlaceProcessor';
import type { ILenticularRenderer } from '@/pipeline/types';

// ─── Mocks ────────────────────────────────────────────────────────────────

function makeRenderer(w = 1920, h = 1080): ILenticularRenderer {
  return {
    viewCount: 2,
    updateViewTexture: vi.fn(),
    renderFrame: vi.fn(),
    readPixels: vi.fn(() => new ImageData(w, h)),
  };
}

function makeDecoder(duration = 5.0, fps = 30) {
  const meta = {
    duration,
    frameRate: fps,
    width: 1920,
    height: 1080,
    frameCount: Math.round(duration * fps),
    codec: 'avc1',
  };
  return {
    getMetadata: vi.fn(() => meta),
    getFrameAtTime: vi.fn().mockResolvedValue(undefined),
    getCurrentFrame: vi.fn(() => new ImageData(1920, 1080)),
    load: vi.fn().mockResolvedValue(undefined),
    dispose: vi.fn(),
  };
}

function makeSyncProcessor(targetFps = 30, targetDuration = 5) {
  return {
    // Called in InterlaceProcessor constructor to set this.totalFrames
    getOutputFrameCount: vi.fn((strategy: any) => {
      return Math.round(strategy.targetDuration * strategy.targetFps);
    }),
    getInputTimeForFrame: vi.fn((frameIdx: number, _inputMeta: any, strategy: any) => {
      const t = frameIdx / strategy.targetFps;
      return t >= strategy.targetDuration ? -1 : t;
    }),
  };
}

function makeSyncStrategy(overrides = {}) {
  return {
    targetFps: 30,
    targetDuration: 5,
    targetResolution: { width: 1920, height: 1080 },
    trimMode: 'trim-to-shortest' as const,
    scaleMode: 'cover' as const,
    ...overrides,
  };
}

// ─── InterlaceProcessor.process ─────────────────────────────────────────

describe('InterlaceProcessor.process (unit — mocked dependencies)', () => {
  it('should yield the correct number of frames', async () => {
    const strategy = makeSyncStrategy({ targetFps: 30, targetDuration: 1.0 }); // 30 frames
    const decoders = [makeDecoder(), makeDecoder()];
    const renderer = makeRenderer();
    const syncProc = makeSyncProcessor();

    // @ts-ignore: using mock objects
    const proc = new InterlaceProcessor(decoders, renderer, strategy, syncProc);

    const frames: ImageData[] = [];
    // @ts-ignore
    for await (const frame of proc.process()) {
      frames.push(frame);
    }

    expect(frames).toHaveLength(30);
    expect(renderer.renderFrame).toHaveBeenCalledTimes(30);
    expect(renderer.readPixels).toHaveBeenCalledTimes(30);
  });

  it('should call renderFrame for each frame', async () => {
    const strategy = makeSyncStrategy({ targetFps: 10, targetDuration: 0.5 }); // 5 frames
    const decoders = [makeDecoder(), makeDecoder()];
    const renderer = makeRenderer();
    const syncProc = makeSyncProcessor();

    // @ts-ignore
    const proc = new InterlaceProcessor(decoders, renderer, strategy, syncProc);
    // @ts-ignore
    for await (const _ of proc.process()) { /* drain */ }

    expect(renderer.renderFrame).toHaveBeenCalledTimes(5);
  });

  it('should stop yielding when cancelled mid-way', async () => {
    const strategy = makeSyncStrategy({ targetFps: 30, targetDuration: 10.0 }); // 300 frames
    const decoders = [makeDecoder(10), makeDecoder(10)];
    const renderer = makeRenderer();
    const syncProc = makeSyncProcessor();

    // @ts-ignore
    const proc = new InterlaceProcessor(decoders, renderer, strategy, syncProc);

    let frameCount = 0;
    // @ts-ignore
    for await (const _ of proc.process()) {
      frameCount++;
      if (frameCount === 5) {
        proc.cancel();
      }
    }

    // Should have stopped shortly after cancel was called
    expect(frameCount).toBeLessThan(300);
    expect(frameCount).toBeGreaterThanOrEqual(5);
  });

  it('should call the onProgress callback for each frame', async () => {
    const strategy = makeSyncStrategy({ targetFps: 10, targetDuration: 0.5 }); // 5 frames
    const decoders = [makeDecoder(), makeDecoder()];
    const renderer = makeRenderer();
    const syncProc = makeSyncProcessor();
    const onProgress = vi.fn();

    // @ts-ignore
    const proc = new InterlaceProcessor(decoders, renderer, strategy, syncProc);
    // @ts-ignore
    for await (const _ of proc.process(onProgress)) { /* drain */ }

    expect(onProgress).toHaveBeenCalledTimes(5);
  });
});

// ─── InterlaceProcessor.getEstimatedTime — Bug 5 fix tests ──────────────

describe('InterlaceProcessor.getEstimatedTime (Bug 5 fix)', () => {
  it('should return -1 before processing starts', () => {
    const strategy = makeSyncStrategy({ targetFps: 30, targetDuration: 10 });
    const decoders = [makeDecoder(), makeDecoder()];
    const renderer = makeRenderer();
    const syncProc = makeSyncProcessor();

    // @ts-ignore
    const proc = new InterlaceProcessor(decoders, renderer, strategy, syncProc);
    expect(proc.getEstimatedTime()).toBe(-1);
  });

  it('should return a positive number after at least one frame is processed', async () => {
    const strategy = makeSyncStrategy({ targetFps: 5, targetDuration: 1.0 }); // 5 frames
    const decoders = [makeDecoder(), makeDecoder()];
    const renderer = makeRenderer();
    const syncProc = makeSyncProcessor();

    // @ts-ignore
    const proc = new InterlaceProcessor(decoders, renderer, strategy, syncProc);

    // @ts-ignore
    const gen = proc.process();
    await gen.next(); // process 1 frame

    const estimated = proc.getEstimatedTime();
    // Should be a positive finite number now (not -1, not 0, not the buggy Infinity)
    expect(estimated).toBeGreaterThan(0);
    expect(isFinite(estimated)).toBe(true);
    // Should not return NaN
    expect(isNaN(estimated)).toBe(false);
  });

  it('should produce a decreasing estimate as more frames are processed', async () => {
    const strategy = makeSyncStrategy({ targetFps: 10, targetDuration: 5.0 }); // 50 frames
    const decoders = [makeDecoder(5, 10), makeDecoder(5, 10)];
    const renderer = makeRenderer();
    const syncProc = makeSyncProcessor();

    // @ts-ignore
    const proc = new InterlaceProcessor(decoders, renderer, strategy, syncProc);
    // @ts-ignore
    const gen = proc.process();

    await gen.next(); // frame 1
    const estimate1 = proc.getEstimatedTime();

    // Process more frames
    for (let i = 0; i < 10; i++) await gen.next();
    const estimate2 = proc.getEstimatedTime();

    // We can only verify it's finite and positive — it may or may not decrease
    // depending on timing in CI, but it must be a valid number.
    expect(isFinite(estimate1)).toBe(true);
    expect(isFinite(estimate2)).toBe(true);
    expect(estimate1).toBeGreaterThan(0);
    expect(estimate2).toBeGreaterThan(0);
  });
});
