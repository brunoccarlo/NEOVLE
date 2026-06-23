/**
 * Vitest setup file — loaded before each test file.
 *
 * Provides polyfills for browser APIs that jsdom does not implement
 * but that our pipeline code uses:
 *   - ImageData      (used by VideoDecoder, InterlaceProcessor, FrameValidator)
 *   - OffscreenCanvas (used by VideoEncoder)
 *   - performance.now (usually available but ensure it's there)
 */

// ─── ImageData polyfill ───────────────────────────────────────────────────

if (typeof globalThis.ImageData === 'undefined') {
  class ImageDataPolyfill {
    readonly data: Uint8ClampedArray;
    readonly width: number;
    readonly height: number;
    readonly colorSpace: string;

    constructor(
      dataOrWidth: Uint8ClampedArray | number,
      widthOrHeight: number,
      heightOrSettings?: number | ImageDataSettings
    ) {
      if (typeof dataOrWidth === 'number') {
        // ImageData(width, height) constructor
        this.width = dataOrWidth;
        this.height = widthOrHeight;
        this.data = new Uint8ClampedArray(this.width * this.height * 4);
        this.colorSpace = (heightOrSettings as ImageDataSettings)?.colorSpace ?? 'srgb';
      } else {
        // ImageData(data, width[, height]) constructor
        this.data = dataOrWidth as Uint8ClampedArray;
        this.width = widthOrHeight;
        this.height = typeof heightOrSettings === 'number'
          ? heightOrSettings
          : this.data.length / 4 / this.width;
        this.colorSpace = 'srgb';
      }
    }
  }

  // @ts-ignore
  globalThis.ImageData = ImageDataPolyfill;
}

// ─── OffscreenCanvas stub ─────────────────────────────────────────────────

if (typeof globalThis.OffscreenCanvas === 'undefined') {
  class OffscreenCanvasStub {
    width: number;
    height: number;

    constructor(width: number, height: number) {
      this.width = width;
      this.height = height;
    }

    getContext() {
      return null; // Tests that need a real context use WebGL mocks
    }

    convertToBlob(): Promise<Blob> {
      return Promise.resolve(new Blob([]));
    }
  }

  // @ts-ignore
  globalThis.OffscreenCanvas = OffscreenCanvasStub;
}
