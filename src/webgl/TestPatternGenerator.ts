/**
 * @module TestPatternGenerator
 *
 * Generates calibration test patterns for lenticular interlace alignment.
 * Each pattern mode produces per-view images designed to help verify
 * pitch, offset, angle, and view ordering.
 *
 * Usage:
 * ```ts
 * const gen = new TestPatternGenerator({
 *   width: 1920,
 *   height: 1080,
 *   numViews: 4,
 *   pitch: 3.5,
 * });
 *
 * // Get a single view's pattern
 * const canvas = gen.generateViewGrid(2);   // view index 2
 *
 * // Get all views as ImageData[]
 * const allViews = gen.generateAllViews('viewgrid');
 * ```
 */

// ============================================================================
// Types
// ============================================================================

/** Available test pattern modes. */
export type PatternMode = 'viewgrid' | 'verticallines' | 'diagonalgradient' | 'checkerboard';

/** Configuration for the test pattern generator. */
export interface TestPatternConfig {
  /** Output width in pixels. */
  width: number;
  /** Output height in pixels. */
  height: number;
  /** Number of views (1–6). */
  numViews: number;
  /** Lenticule pitch in pixels (used by line & checkerboard patterns). */
  pitch: number;
}

/** RGBA colour as [r, g, b, a] with values in 0–255. */
type RGBA = [number, number, number, number];

// ============================================================================
// Constants
// ============================================================================

/**
 * Distinctive solid colours for up to 6 views.
 * Chosen for maximum perceptual contrast when interlaced.
 */
const VIEW_COLORS: RGBA[] = [
  [255,  50,  50, 255], // red
  [50,  100, 255, 255], // blue
  [50,  220,  50, 255], // green
  [255, 220,  50, 255], // yellow
  [50,  220, 220, 255], // cyan
  [220,  50, 220, 255], // magenta
];

// ============================================================================
// TestPatternGenerator
// ============================================================================

/**
 * Generates per-view calibration images for lenticular alignment testing.
 *
 * Four modes are available:
 * 1. **View Grid** — Each view gets a uniform solid colour.
 * 2. **Vertical Lines** — White lines at each view's lenticule position.
 * 3. **Diagonal Gradient** — Intensity gradients at different angles per view.
 * 4. **Checkerboard** — High-frequency spatial pattern for Moiré detection.
 */
export class TestPatternGenerator {
  private config: TestPatternConfig;

  constructor(config: TestPatternConfig) {
    if (config.numViews < 1 || config.numViews > 6) {
      throw new Error(`numViews must be 1–6, got ${config.numViews}`);
    }
    if (config.pitch <= 0) {
      throw new Error(`pitch must be > 0, got ${config.pitch}`);
    }
    this.config = { ...config };
  }

  // ========================================================================
  // Public API — generate all views for a given mode
  // ========================================================================

  /**
   * Generate test pattern images for all views in the chosen mode.
   *
   * @param mode - The pattern mode to generate.
   * @returns An array of HTMLCanvasElement, one per view.
   */
  generateAllViews(mode: PatternMode): HTMLCanvasElement[] {
    const { numViews } = this.config;
    const views: HTMLCanvasElement[] = [];

    for (let i = 0; i < numViews; i++) {
      switch (mode) {
        case 'viewgrid':
          views.push(this.generateViewGrid(i));
          break;
        case 'verticallines':
          views.push(this.generateVerticalLines(i));
          break;
        case 'diagonalgradient':
          views.push(this.generateDiagonalGradient(i));
          break;
        case 'checkerboard':
          views.push(this.generateCheckerboard(i));
          break;
      }
    }

    return views;
  }

  /**
   * Generate test pattern ImageData for all views in the chosen mode.
   *
   * @param mode - The pattern mode to generate.
   * @returns An array of ImageData, one per view.
   */
  generateAllViewsAsImageData(mode: PatternMode): ImageData[] {
    return this.generateAllViews(mode).map((canvas) => {
      const ctx = canvas.getContext('2d')!;
      return ctx.getImageData(0, 0, canvas.width, canvas.height);
    });
  }

  // ========================================================================
  // Mode 1 — View Grid (solid colour per view)
  // ========================================================================

  /**
   * Generate a uniform solid-colour image for a single view.
   * Each view gets a distinct colour from the VIEW_COLORS palette.
   *
   * @param viewIndex - View index (0-based).
   * @returns HTMLCanvasElement filled with the view's colour.
   */
  generateViewGrid(viewIndex: number): HTMLCanvasElement {
    const { width, height } = this.config;
    const canvas = this.createCanvas(width, height);
    const ctx = canvas.getContext('2d')!;

    const [r, g, b] = VIEW_COLORS[viewIndex % VIEW_COLORS.length];
    ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
    ctx.fillRect(0, 0, width, height);

    // Draw view number label for identification
    this.drawLabel(ctx, `View ${viewIndex}`, width, height);

    return canvas;
  }

  // ========================================================================
  // Mode 2 — Vertical Lines
  // ========================================================================

  /**
   * Generate a vertical-line pattern for a single view.
   * White vertical lines appear at the pixel positions where this view
   * would be visible through the lenticular lens; background is black.
   *
   * @param viewIndex - View index (0-based).
   * @returns HTMLCanvasElement with the line pattern.
   */
  generateVerticalLines(viewIndex: number): HTMLCanvasElement {
    const { width, height, pitch, numViews } = this.config;
    const canvas = this.createCanvas(width, height);
    const ctx = canvas.getContext('2d')!;

    // Start with black background
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, width, height);

    // Use ImageData for pixel-precise drawing
    const imageData = ctx.getImageData(0, 0, width, height);
    const data = imageData.data;

    const [r, g, b] = VIEW_COLORS[viewIndex % VIEW_COLORS.length];

    // Center anchor: mirrors the corrected shader logic.
    // Instead of `x % pitch` (which accumulates float error column-by-column),
    // we compute the integer lenticule index and recover the intra-lenticule
    // position by subtraction. This guarantees uniform stripe widths across
    // the full frame, with any rounding adjustment at the extreme edges only.
    const centerX = width / 2;

    for (let x = 0; x < width; x++) {
      // Coordinate relative to center of frame
      const coordFromCenter = x - centerX;
      // Integer lenticule index (no drift across lenticules)
      const lensIdx = Math.floor(coordFromCenter / pitch);
      // Exact start of this lenticule
      const lensStart = lensIdx * pitch;
      // Position within the lenticule [0, pitch)
      const within = coordFromCenter - lensStart;
      // Slot index for this pixel — uniform division of [0, pitch)
      const slotIndex = Math.floor((within * numViews) / pitch);

      if (slotIndex === viewIndex) {
        // Draw a vertical line at this x for the full height
        for (let y = 0; y < height; y++) {
          const idx = (y * width + x) * 4;
          data[idx]     = r;
          data[idx + 1] = g;
          data[idx + 2] = b;
          data[idx + 3] = 255;
        }
      }
    }

    ctx.putImageData(imageData, 0, 0);
    return canvas;
  }

  // ========================================================================
  // Mode 3 — Diagonal Gradient
  // ========================================================================

  /**
   * Generate a diagonal gradient pattern for a single view.
   * Each view gets a gradient at a different angle, using the view's colour.
   * This helps verify that view ordering and alignment are correct across
   * the entire frame.
   *
   * @param viewIndex - View index (0-based).
   * @returns HTMLCanvasElement with the gradient.
   */
  generateDiagonalGradient(viewIndex: number): HTMLCanvasElement {
    const { width, height, numViews } = this.config;
    const canvas = this.createCanvas(width, height);
    const ctx = canvas.getContext('2d')!;

    const imageData = ctx.getImageData(0, 0, width, height);
    const data = imageData.data;

    const [r, g, b] = VIEW_COLORS[viewIndex % VIEW_COLORS.length];

    // Angle varies per view — spread evenly across 180°
    const angle = (viewIndex / numViews) * Math.PI;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);

    // Project each pixel onto the gradient axis
    const maxProj = Math.abs(cosA) * width + Math.abs(sinA) * height;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        // Normalised position along gradient axis [0..1]
        const proj = (x * cosA + y * sinA + maxProj * 0.5) / maxProj;
        const t = Math.max(0, Math.min(1, proj));

        const idx = (y * width + x) * 4;
        data[idx] = Math.round(r * t);
        data[idx + 1] = Math.round(g * t);
        data[idx + 2] = Math.round(b * t);
        data[idx + 3] = 255;
      }
    }

    ctx.putImageData(imageData, 0, 0);
    return canvas;
  }

  // ========================================================================
  // Mode 4 — Checkerboard
  // ========================================================================

  /**
   * Generate a high-frequency checkerboard pattern for a single view.
   * The checker size is derived from the pitch to create Moiré-sensitive
   * patterns that reveal misalignment.
   *
   * @param viewIndex - View index (0-based).
   * @returns HTMLCanvasElement with the checkerboard.
   */
  generateCheckerboard(viewIndex: number): HTMLCanvasElement {
    const { width, height, pitch, numViews } = this.config;
    const canvas = this.createCanvas(width, height);
    const ctx = canvas.getContext('2d')!;

    const imageData = ctx.getImageData(0, 0, width, height);
    const data = imageData.data;

    const [r, g, b] = VIEW_COLORS[viewIndex % VIEW_COLORS.length];

    // Stripe width per view: the exact float width of one view's slot within
    // a lenticule. Using the same center-anchored integer-slot arithmetic as
    // the corrected shader ensures the checkerboard aligns perfectly with the
    // rendered interlace pattern.
    const slotWidth = pitch / numViews; // float — can be fractional

    // Center anchors for X and Y axes
    const centerX = width / 2;
    const centerY = height / 2;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        // ── X axis: center-anchored integer slot (matches shader) ──────────
        const coordX      = x - centerX;
        const lensIdxX    = Math.floor(coordX / pitch);
        const withinX     = coordX - lensIdxX * pitch; // [0, pitch)
        const slotIdxX    = Math.floor((withinX * numViews) / pitch);

        // ── Y axis: uniform checker row index ─────────────────────────────
        const coordY   = y - centerY;
        const checkerY = Math.floor(coordY / slotWidth);

        // Checker: alternate on (slotIdxX + checkerY) parity, shifted per view
        const isLight = ((slotIdxX + viewIndex + checkerY) % 2 + 2) % 2 === 0;

        const idx = (y * width + x) * 4;
        if (isLight) {
          data[idx]     = r;
          data[idx + 1] = g;
          data[idx + 2] = b;
        } else {
          data[idx]     = 0;
          data[idx + 1] = 0;
          data[idx + 2] = 0;
        }
        data[idx + 3] = 255;
      }
    }

    ctx.putImageData(imageData, 0, 0);
    return canvas;
  }

  // ========================================================================
  // Convenience — get a single view's ImageData for any mode
  // ========================================================================

  /**
   * Generate a single view's pattern as ImageData.
   *
   * @param mode - The pattern mode.
   * @param viewIndex - The view index (0-based).
   * @returns ImageData for the specified view and mode.
   */
  generateViewImageData(mode: PatternMode, viewIndex: number): ImageData {
    let canvas: HTMLCanvasElement;

    switch (mode) {
      case 'viewgrid':
        canvas = this.generateViewGrid(viewIndex);
        break;
      case 'verticallines':
        canvas = this.generateVerticalLines(viewIndex);
        break;
      case 'diagonalgradient':
        canvas = this.generateDiagonalGradient(viewIndex);
        break;
      case 'checkerboard':
        canvas = this.generateCheckerboard(viewIndex);
        break;
    }

    const ctx = canvas.getContext('2d')!;
    return ctx.getImageData(0, 0, canvas.width, canvas.height);
  }

  // ========================================================================
  // Private helpers
  // ========================================================================

  /** Create an offscreen canvas element with the given dimensions. */
  private createCanvas(width: number, height: number): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }

  /**
   * Draw a semi-transparent label in the centre of the canvas.
   * Useful for visually identifying which view is which.
   */
  private drawLabel(
    ctx: CanvasRenderingContext2D,
    text: string,
    width: number,
    height: number,
  ): void {
    const fontSize = Math.max(16, Math.min(width, height) * 0.08);
    ctx.font = `bold ${fontSize}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Shadow for readability on any background
    ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
    ctx.fillText(text, width / 2 + 2, height / 2 + 2);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.fillText(text, width / 2, height / 2);
  }

  // ========================================================================
  // Configuration update
  // ========================================================================

  /** Update the generator configuration. */
  updateConfig(config: Partial<TestPatternConfig>): void {
    Object.assign(this.config, config);
    if (this.config.numViews < 1 || this.config.numViews > 6) {
      throw new Error(`numViews must be 1–6, got ${this.config.numViews}`);
    }
    if (this.config.pitch <= 0) {
      throw new Error(`pitch must be > 0, got ${this.config.pitch}`);
    }
  }

  /** Get the current configuration. */
  getConfig(): Readonly<TestPatternConfig> {
    return { ...this.config };
  }
}
