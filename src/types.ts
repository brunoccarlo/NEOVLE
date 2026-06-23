// ============================================================
// NEOVLE — Core Type Definitions
// Lenticular Video & Image Production Pipeline
// ============================================================

// --- Static Image Mode (preserved from original) ---

export interface LenticularImage {
  id: string;
  file?: File;
  name: string;
  previewUrl: string;
  storageKey?: string;
  storageUrl?: string;
  exposure: number;     // -100 to 100
  contrast: number;     // 0 to 200 (100 = neutral)
  saturation: number;   // 0 to 200 (100 = neutral)
  sharpness: number;    // 0 to 100
  order: number;        // position in view stack
}

// --- Video Mode ---

export interface VideoView {
  id: string;
  file?: File;
  name: string;
  previewUrl: string;
  storageKey?: string;
  storageUrl?: string;
  thumbnailUrl: string;
  duration: number;       // seconds
  frameRate: number;      // fps
  width: number;          // pixels
  height: number;         // pixels
  frameCount: number;
  order: number;          // position in view stack (0-5)
  trimStart: number;      // seconds — for sync alignment
  trimEnd: number;        // seconds
  exposure: number;
  contrast: number;
  saturation: number;
}

export const MAX_VIEWS = 6;

export const VIEW_COLORS: readonly string[] = [
  '#ef4444', // View 1 — Red
  '#3b82f6', // View 2 — Blue
  '#22c55e', // View 3 — Green
  '#eab308', // View 4 — Yellow
  '#06b6d4', // View 5 — Cyan
  '#d946ef', // View 6 — Magenta
] as const;

export const VIEW_LABELS = ['A', 'B', 'C', 'D', 'E', 'F'] as const;

// --- Display Profile ---

export interface DisplayProfile {
  id: string;
  name: string;               // e.g., "Samsung 55\" 4K + 35 LPI"
  manufacturer: string;
  panelSize: number;           // inches (diagonal)
  panelWidth: number;          // pixels
  panelHeight: number;         // pixels
  physicalWidthMm: number;     // physical width in mm
  lpi: number;                 // lines per inch of lenticular film
  pitchPixels: number;         // calculated: lens pitch / pixel pitch (float!)
  numViews: number;            // 2-6
  viewOrder: string[];         // e.g., ['A', 'B']
  offsetX: number;             // horizontal sub-pixel offset
  angle: number;               // lens tilt in degrees
  stretch: number;             // global horizontal stretch factor
  gamma: number;               // gamma correction exponent
  brightness: number;          // 1.0 = neutral
  saturation: number;          // 1.0 = neutral
  interpolation: InterpolationMode;
  notes: string;
  createdAt: string;           // ISO date
  updatedAt: string;
  orientation: 'landscape' | 'portrait';
  lensOrientation: 'vertical' | 'horizontal';
  videoRotation: 0 | 90 | 180 | 270;
}

export type InterpolationMode = 'nearest' | 'bilinear' | 'bicubic';

// --- Shader Uniforms ---

export interface ShaderUniforms {
  pitch: number;
  offset: number;
  angle: number;
  numViews: number;
  stretch: number;
  gamma: number;
  brightness: number;
  saturation: number;
  resolution: [number, number];
  showSingleView: number;   // -1 = show all, 0-5 = isolate specific view
  interpolation: InterpolationMode;
}

// --- Export Configuration ---

export type ExportMethod = 'webcodecs' | 'ffmpeg-wasm' | 'png-sequence';
export type ExportCodec = 'h264' | 'h265' | 'vp9' | 'prores' | 'png';

export interface ExportConfig {
  method: ExportMethod;
  codec: ExportCodec;
  quality: number;           // CRF (0-51 for h264/h265, 0-63 for vp9) or quality level
  width: number;
  height: number;
  fps: number;
  filename: string;
}

export const EXPORT_QUALITY_WARNINGS: Record<ExportMethod, string> = {
  'webcodecs': 
    'WebCodecs usa compressão inter-frame (H.264/VP9) que pode degradar o padrão de faixas verticais do entrelaçamento lenticular. Para masters, use FFmpeg WASM com ProRes ou exporte PNG Sequence.',
  'ffmpeg-wasm': 
    'FFmpeg WASM permite codecs profissionais (ProRes, H.265 com CRF baixo) que preservam melhor o entrelaçamento. Requer mais memória (~30MB WASM + buffers de vídeo).',
  'png-sequence': 
    'Exporta frames lossless em PNG + script FFmpeg para montagem local. Qualidade máxima garantida. Requer que o usuário execute o script com FFmpeg instalado.',
  };

// --- Sync Processing ---
// NOTE: SyncWarning, TrimMode, and ScaleMode are canonical in pipeline/types.ts
// We define the app-layer variants here that the UI components use.

export type SyncSeverity = 'info' | 'warning' | 'error';

/**
 * App-layer sync warning (used by SyncPanel UI).
 * The pipeline layer uses pipeline/types.ts SyncWarning with a different shape.
 */
export interface SyncWarning {
  type: 'fps-mismatch' | 'duration-mismatch' | 'resolution-mismatch' | 'codec-mismatch';
  severity: SyncSeverity;
  message: string;
  details: string;
}

export interface SyncAnalysis {
  fpsMatch: boolean;
  durationMatch: boolean;
  resolutionMatch: boolean;
  warnings: SyncWarning[];
  commonFps: number;
  minDuration: number;
  maxDuration: number;
  commonWidth: number;
  commonHeight: number;
}

/** Duration alignment strategy — values used by the SyncPanel UI. */
export type TrimMode = 'shortest' | 'longest-loop' | 'custom';
/** Resolution scaling strategy. */
export type ScaleMode = 'cover' | 'contain' | 'stretch';

/**
 * App-layer sync strategy. Stored in project state and consumed by ExportPanel.
 * Uses flat targetWidth/targetHeight (not nested Resolution) for easier form binding.
 * totalOutputFrames is pre-computed to avoid redundant calculations in the UI.
 */
export interface SyncStrategy {
  targetFps: number;
  targetDuration: number;
  targetWidth: number;
  targetHeight: number;
  trimMode: TrimMode;
  scaleMode: ScaleMode;
  /** Pre-computed: Math.round(targetDuration * targetFps) */
  totalOutputFrames: number;
}

// --- Processing Progress ---

export interface ProcessingProgress {
  stage: 'analyzing' | 'syncing' | 'interlacing' | 'encoding' | 'validating' | 'complete' | 'error';
  currentFrame: number;
  totalFrames: number;
  framesPerSecond: number;
  elapsedMs: number;
  estimatedRemainingMs: number;
  percentage: number;
  message: string;
}

// --- Test Patterns ---

export type TestPatternMode = 'view-grid' | 'vertical-lines' | 'diagonal-gradient' | 'checkerboard';

// --- App Mode ---

export type AppMode = 'image' | 'video';

// --- Project State ---

export interface LenticularProject {
  mode: AppMode;
  // Image mode
  images: LenticularImage[];
  // Video mode
  views: VideoView[];
  // Shared
  profile: DisplayProfile;
  syncStrategy: SyncStrategy | null;
  exportConfig: ExportConfig;
  // UI state
  isProcessing: boolean;
  processingProgress: ProcessingProgress | null;
  activeTestPattern: TestPatternMode | null;
  currentFrame: number;
  isPlaying: boolean;
  showSingleView: number; // -1 = all
}

// --- Default Values ---

export function createDefaultProfile(): DisplayProfile {
  return {
    id: 'default',
    name: 'Generic 55" 4K + 35 LPI',
    manufacturer: 'generic',
    panelSize: 55,
    panelWidth: 3840,
    panelHeight: 2160,
    physicalWidthMm: 1218,
    lpi: 35,
    pitchPixels: 2.29,
    numViews: 2,
    viewOrder: ['A', 'B'],
    offsetX: 0,
    angle: 0,
    stretch: 1.0,
    gamma: 2.2,
    brightness: 1.0,
    saturation: 1.0,
    interpolation: 'bilinear',
    notes: '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    orientation: 'landscape',
    lensOrientation: 'vertical',
    videoRotation: 0,
  };
}

export function createDefaultExportConfig(): ExportConfig {
  return {
    method: 'webcodecs',
    codec: 'h264',
    quality: 80,
    width: 3840,
    height: 2160,
    fps: 30,
    filename: 'neovle-output',
  };
}

export function createDefaultSyncStrategy(): SyncStrategy {
  return {
    targetFps: 30,
    targetDuration: 0,
    targetWidth: 3840,
    targetHeight: 2160,
    trimMode: 'shortest',
    scaleMode: 'cover',
    totalOutputFrames: 0,
  };
}

/**
 * Calculate pitch in pixels from physical parameters.
 * pitchPixels = (25.4 / lpi) / (physicalWidthMm / panelWidth)
 */
export function calculatePitchPixels(
  lpi: number, 
  physicalWidthMm: number, 
  panelWidth: number
): number {
  const lensPitchMm = 25.4 / lpi;
  const pixelPitchMm = physicalWidthMm / panelWidth;
  return lensPitchMm / pixelPitchMm;
}

/**
 * Calculate effective resolution per view.
 */
export function calculateEffectiveResolution(
  panelWidth: number,
  pitchPixels: number,
  numViews: number
): number {
  const lenticules = panelWidth / pitchPixels;
  const columnsPerView = pitchPixels / numViews;
  return Math.floor(lenticules * columnsPerView);
}
