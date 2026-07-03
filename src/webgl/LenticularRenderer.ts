/**
 * @module LenticularRenderer
 *
 * Production-ready WebGL2 renderer for lenticular video interlacing.
 *
 * Interlaces up to 6 video view textures through a fragment shader that
 * simulates lenticular lens behaviour with sub-pixel pitch precision.
 *
 * Usage:
 * ```ts
 * const renderer = new LenticularRenderer(canvas);
 * await renderer.init();
 * renderer.createTextures(4);
 * renderer.updateViewTexture(0, videoElement);
 * renderer.setUniforms({ pitch: 3.5, numViews: 4 });
 * renderer.startPreview();   // requestAnimationFrame loop
 * renderer.stopPreview();
 * const pixels = renderer.readPixels();
 * renderer.dispose();
 * ```
 */

// ============================================================================
// Shader sources (embedded as template literals for Next.js bundling)
// ============================================================================

const VERT_SOURCE = `#version 300 es
// Fullscreen quad from gl_VertexID — no VBO needed.
out vec2 v_texcoord;
void main() {
    float x = float((gl_VertexID & 1) * 2 - 1);
    float y = float((gl_VertexID >> 1) * 2 - 1);
    v_texcoord = vec2(x, y) * 0.5 + 0.5;
    gl_Position = vec4(x, y, 0.0, 1.0);
}
`;

const FRAG_SOURCE = `#version 300 es
precision highp float;
precision highp int;

uniform sampler2D u_view_tex_0;
uniform sampler2D u_view_tex_1;
uniform sampler2D u_view_tex_2;
uniform sampler2D u_view_tex_3;
uniform sampler2D u_view_tex_4;
uniform sampler2D u_view_tex_5;

uniform float u_pitch;
uniform float u_offset;
uniform float u_angle;
uniform int   u_num_views;
uniform float u_stretch;
uniform int   u_lens_orientation;
uniform int   u_video_rotation;

uniform float u_gamma;
uniform float u_brightness;
uniform float u_saturation;

uniform vec2  u_resolution;
uniform int   u_show_single_view;

// Bug 7 fix: real interpolation mode uniform
// 0 = nearest, 1 = bilinear (GPU sampler), 2 = bicubic Catmull-Rom (manual 4x4)
uniform int   u_interpolation;
// Texel size for bicubic taps (1.0 / textureSize). Set by the renderer each frame.
uniform vec2  u_tex_size;

in vec2 v_texcoord;
out vec4 fragColor;

// ============================================================================
// Catmull-Rom cubic weight for distance t from sample centre.
// ============================================================================
float cubicWeight(float t) {
    float a = 0.5; // Catmull-Rom tension
    t = abs(t);
    if (t < 1.0) return (2.0 - 5.0*a)*t*t*t + (-3.0 + 4.0*a)*t*t + 1.0;
    if (t < 2.0) return (-a)*t*t*t + (5.0*a)*t*t + (-8.0*a)*t + 4.0*a;
    return 0.0;
}

// ============================================================================
// 4x4-tap Catmull-Rom bicubic sample for a single sampler2D.
// ============================================================================
vec4 bicubicSample0(vec2 uv) {
    vec2 pixel = uv / u_tex_size - 0.5;
    vec2 f  = fract(pixel);
    vec2 p  = (floor(pixel) + 0.5) * u_tex_size;
    float wx[4]; float wy[4];
    wx[0]=cubicWeight(-1.0-f.x); wx[1]=cubicWeight(-f.x); wx[2]=cubicWeight(1.0-f.x); wx[3]=cubicWeight(2.0-f.x);
    wy[0]=cubicWeight(-1.0-f.y); wy[1]=cubicWeight(-f.y); wy[2]=cubicWeight(1.0-f.y); wy[3]=cubicWeight(2.0-f.y);
    vec4 r=vec4(0.0);
    for (int j=0;j<4;j++) for (int i=0;i<4;i++) {
        vec2 sp = p + vec2(float(i)-1.0, float(j)-1.0)*u_tex_size;
        r += texture(u_view_tex_0, clamp(sp, u_tex_size, 1.0-u_tex_size)) * wx[i]*wy[j];
    }
    return r;
}
vec4 bicubicSample1(vec2 uv) {
    vec2 pixel = uv / u_tex_size - 0.5;
    vec2 f  = fract(pixel);
    vec2 p  = (floor(pixel) + 0.5) * u_tex_size;
    float wx[4]; float wy[4];
    wx[0]=cubicWeight(-1.0-f.x); wx[1]=cubicWeight(-f.x); wx[2]=cubicWeight(1.0-f.x); wx[3]=cubicWeight(2.0-f.x);
    wy[0]=cubicWeight(-1.0-f.y); wy[1]=cubicWeight(-f.y); wy[2]=cubicWeight(1.0-f.y); wy[3]=cubicWeight(2.0-f.y);
    vec4 r=vec4(0.0);
    for (int j=0;j<4;j++) for (int i=0;i<4;i++) {
        vec2 sp = p + vec2(float(i)-1.0, float(j)-1.0)*u_tex_size;
        r += texture(u_view_tex_1, clamp(sp, u_tex_size, 1.0-u_tex_size)) * wx[i]*wy[j];
    }
    return r;
}
vec4 bicubicSample2(vec2 uv) {
    vec2 pixel = uv / u_tex_size - 0.5;
    vec2 f  = fract(pixel);
    vec2 p  = (floor(pixel) + 0.5) * u_tex_size;
    float wx[4]; float wy[4];
    wx[0]=cubicWeight(-1.0-f.x); wx[1]=cubicWeight(-f.x); wx[2]=cubicWeight(1.0-f.x); wx[3]=cubicWeight(2.0-f.x);
    wy[0]=cubicWeight(-1.0-f.y); wy[1]=cubicWeight(-f.y); wy[2]=cubicWeight(1.0-f.y); wy[3]=cubicWeight(2.0-f.y);
    vec4 r=vec4(0.0);
    for (int j=0;j<4;j++) for (int i=0;i<4;i++) {
        vec2 sp = p + vec2(float(i)-1.0, float(j)-1.0)*u_tex_size;
        r += texture(u_view_tex_2, clamp(sp, u_tex_size, 1.0-u_tex_size)) * wx[i]*wy[j];
    }
    return r;
}
vec4 bicubicSample3(vec2 uv) {
    vec2 pixel = uv / u_tex_size - 0.5;
    vec2 f  = fract(pixel);
    vec2 p  = (floor(pixel) + 0.5) * u_tex_size;
    float wx[4]; float wy[4];
    wx[0]=cubicWeight(-1.0-f.x); wx[1]=cubicWeight(-f.x); wx[2]=cubicWeight(1.0-f.x); wx[3]=cubicWeight(2.0-f.x);
    wy[0]=cubicWeight(-1.0-f.y); wy[1]=cubicWeight(-f.y); wy[2]=cubicWeight(1.0-f.y); wy[3]=cubicWeight(2.0-f.y);
    vec4 r=vec4(0.0);
    for (int j=0;j<4;j++) for (int i=0;i<4;i++) {
        vec2 sp = p + vec2(float(i)-1.0, float(j)-1.0)*u_tex_size;
        r += texture(u_view_tex_3, clamp(sp, u_tex_size, 1.0-u_tex_size)) * wx[i]*wy[j];
    }
    return r;
}
vec4 bicubicSample4(vec2 uv) {
    vec2 pixel = uv / u_tex_size - 0.5;
    vec2 f  = fract(pixel);
    vec2 p  = (floor(pixel) + 0.5) * u_tex_size;
    float wx[4]; float wy[4];
    wx[0]=cubicWeight(-1.0-f.x); wx[1]=cubicWeight(-f.x); wx[2]=cubicWeight(1.0-f.x); wx[3]=cubicWeight(2.0-f.x);
    wy[0]=cubicWeight(-1.0-f.y); wy[1]=cubicWeight(-f.y); wy[2]=cubicWeight(1.0-f.y); wy[3]=cubicWeight(2.0-f.y);
    vec4 r=vec4(0.0);
    for (int j=0;j<4;j++) for (int i=0;i<4;i++) {
        vec2 sp = p + vec2(float(i)-1.0, float(j)-1.0)*u_tex_size;
        r += texture(u_view_tex_4, clamp(sp, u_tex_size, 1.0-u_tex_size)) * wx[i]*wy[j];
    }
    return r;
}
vec4 bicubicSample5(vec2 uv) {
    vec2 pixel = uv / u_tex_size - 0.5;
    vec2 f  = fract(pixel);
    vec2 p  = (floor(pixel) + 0.5) * u_tex_size;
    float wx[4]; float wy[4];
    wx[0]=cubicWeight(-1.0-f.x); wx[1]=cubicWeight(-f.x); wx[2]=cubicWeight(1.0-f.x); wx[3]=cubicWeight(2.0-f.x);
    wy[0]=cubicWeight(-1.0-f.y); wy[1]=cubicWeight(-f.y); wy[2]=cubicWeight(1.0-f.y); wy[3]=cubicWeight(2.0-f.y);
    vec4 r=vec4(0.0);
    for (int j=0;j<4;j++) for (int i=0;i<4;i++) {
        vec2 sp = p + vec2(float(i)-1.0, float(j)-1.0)*u_tex_size;
        r += texture(u_view_tex_5, clamp(sp, u_tex_size, 1.0-u_tex_size)) * wx[i]*wy[j];
    }
    return r;
}

// ============================================================================
// Sample the correct view by index, applying the chosen interpolation mode.
// ============================================================================
vec4 sampleView(int idx, vec2 uv) {
    if (u_interpolation == 2) {
        if (idx == 0) return bicubicSample0(uv);
        if (idx == 1) return bicubicSample1(uv);
        if (idx == 2) return bicubicSample2(uv);
        if (idx == 3) return bicubicSample3(uv);
        if (idx == 4) return bicubicSample4(uv);
        if (idx == 5) return bicubicSample5(uv);
    } else {
        // GPU handles nearest/bilinear via sampler state
        if (idx == 0) return texture(u_view_tex_0, uv);
        if (idx == 1) return texture(u_view_tex_1, uv);
        if (idx == 2) return texture(u_view_tex_2, uv);
        if (idx == 3) return texture(u_view_tex_3, uv);
        if (idx == 4) return texture(u_view_tex_4, uv);
        if (idx == 5) return texture(u_view_tex_5, uv);
    }
    return vec4(0.0);
}

float luminance(vec3 c) {
    return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

void main() {
    vec2 px = v_texcoord * u_resolution;

    // ── Coordenada ajustada e âncora de centro ────────────────────────────
    // A âncora no centro garante que o erro de sub-pixel residual (inevitável
    // com pitch fracionário) seja distribuído simetricamente para as bordas do
    // display, onde é menos perceptível, em vez de acumular da esquerda/topo.
    float adjusted_coord;
    float center_anchor;
    if (u_lens_orientation == 1) {
        // Lentes horizontais — padrão repete no eixo Y
        adjusted_coord = px.y;
        center_anchor  = u_resolution.y * 0.5;
        if (u_angle != 0.0) adjusted_coord += px.x * tan(u_angle);
    } else {
        // Lentes verticais — padrão repete no eixo X
        adjusted_coord = px.x;
        center_anchor  = u_resolution.x * 0.5;
        if (u_angle != 0.0) adjusted_coord += px.y * tan(u_angle);
    }
    adjusted_coord *= u_stretch;

    // ── Cálculo de view_index por índice inteiro de lenticule ─────────────
    // Em vez de fract(coord/pitch) — que acumula erro float ao longo da tela —
    // calculamos: qual lenticule inteira contém este pixel, e qual slot dentro
    // dela ele ocupa. Isso garante faixas de largura uniforme independentemente
    // do pitch fracionário e do número de views.
    //
    //   coord_c   : posição relativa ao centro (reduz magnitude do erro float)
    //   lens_idx  : índice inteiro da lenticule (floor, sem drift acumulativo)
    //   lens_start: início exato da lenticule em coord_c
    //   within    : posição dentro da lenticule [0, pitch) — sempre uniforme
    //   view_index: slot de view por divisão exata dentro de [0, pitch)
    float coord_c   = (adjusted_coord + u_offset) - center_anchor;
    float lens_idx  = floor(coord_c / u_pitch);
    float lens_start = lens_idx * u_pitch;
    float within    = coord_c - lens_start; // evita fract() acumulativo
    int view_index  = int(within * float(u_num_views) / u_pitch);
    view_index = clamp(view_index, 0, u_num_views - 1);
    if (u_show_single_view >= 0) {
        view_index = clamp(u_show_single_view, 0, u_num_views - 1);
    }
    vec2 sampled_uv = v_texcoord;
    if (u_video_rotation == 1) {
        sampled_uv = vec2(v_texcoord.y, 1.0 - v_texcoord.x);
    } else if (u_video_rotation == 2) {
        sampled_uv = vec2(1.0 - v_texcoord.y, v_texcoord.x);
    } else if (u_video_rotation == 3) {
        sampled_uv = vec2(1.0 - v_texcoord.x, 1.0 - v_texcoord.y);
    }
    vec4 color = sampleView(view_index, sampled_uv);
    if (u_gamma != 1.0) {
        color.rgb = pow(max(color.rgb, vec3(0.0)), vec3(1.0 / u_gamma));
    }
    color.rgb *= u_brightness;
    if (u_saturation != 1.0) {
        float lum = luminance(color.rgb);
        color.rgb = mix(vec3(lum), color.rgb, u_saturation);
    }
    fragColor = vec4(clamp(color.rgb, 0.0, 1.0), color.a);
}
`;

// ============================================================================
// Types
// ============================================================================

/** Maximum number of simultaneous views the renderer supports. */
export const MAX_VIEWS = 6;

/** Valid texture source types that can be uploaded to WebGL. */
export type TextureSource =
  | HTMLVideoElement
  | HTMLCanvasElement
  | HTMLImageElement
  | ImageData
  | ImageBitmap
  | OffscreenCanvas;

/** Texture filtering mode. Bicubic uses GPU LINEAR fetch + manual Catmull-Rom kernel. */
export type FilterMode = 'nearest' | 'bilinear' | 'bicubic';

/** All uniforms exposed by the interlacing shader. */
export interface InterlaceUniforms {
  /** Lenticule width in pixels (can be fractional for sub-pixel pitch). */
  pitch: number;
  /** Horizontal offset in pixels — shifts interlace pattern. */
  offset: number;
  /** Lenticule slant angle in radians (0 = perfectly vertical). */
  angle: number;
  /** Number of active views (1–6). */
  numViews: number;
  /** Horizontal stretch factor (default 1.0). */
  stretch: number;
  /** Gamma correction exponent (default 1.0). */
  gamma: number;
  /** Brightness multiplier (default 1.0). */
  brightness: number;
  /** Saturation multiplier (default 1.0, 0 = grayscale). */
  saturation: number;
  /** -1 = interlace all views, 0–5 = show only that view. */
  showSingleView: number;
  /** 0 = vertical, 1 = horizontal. */
  lensOrientation: number;
  /** 0 = 0°, 1 = 90° CW, 2 = 90° CCW, 3 = 180°. */
  videoRotation: number;
  /**
   * Bug 7 fix: interpolation mode.
   * 0 = nearest, 1 = bilinear (GPU default), 2 = bicubic Catmull-Rom.
   */
  interpolation: number;
  /**
   * Bug 7 fix: texel size for bicubic taps (1/texWidth, 1/texHeight).
   * The renderer computes this from the texture dimensions after upload.
   */
  texSize: [number, number];
}

/** Readonly snapshot of renderer state for diagnostics. */
export interface RendererState {
  isInitialized: boolean;
  isContextLost: boolean;
  isPreviewing: boolean;
  textureCount: number;
  canvasWidth: number;
  canvasHeight: number;
  uniforms: Readonly<InterlaceUniforms>;
}

// ============================================================================
// LenticularRenderer
// ============================================================================

/**
 * WebGL2-based renderer for real-time lenticular interlacing.
 *
 * Manages a WebGL2 context, compiles the interlace shaders, handles
 * texture uploads for up to 6 view sources, and renders the interlaced
 * output either continuously (preview) or on-demand (export).
 */
export class LenticularRenderer {
  // --- Canvas & GL ---
  private canvas: HTMLCanvasElement | OffscreenCanvas;
  private gl: WebGL2RenderingContext | null = null;

  // --- Shader program ---
  private program: WebGLProgram | null = null;

  // --- Uniform locations (cached after link) ---
  private uniformLocations: Map<string, WebGLUniformLocation> = new Map();

  // --- View textures ---
  private viewTextures: (WebGLTexture | null)[] = [];
  private textureCount = 0;
  private filterMode: FilterMode = 'bilinear';

  // --- Current uniform values ---
  private uniforms: InterlaceUniforms = {
    pitch: 3.0,
    offset: 0.0,
    angle: 0.0,
    numViews: 3,
    stretch: 1.0,
    gamma: 1.0,
    brightness: 1.0,
    saturation: 1.0,
    showSingleView: -1,
    lensOrientation: 0,
    videoRotation: 0,
    interpolation: 1,    // default: bilinear
    texSize: [1/256, 1/256], // placeholder; updated on texture upload
  };

  // --- State flags ---
  private initialized = false;
  private contextLost = false;
  private previewing = false;
  private rafId: number | null = null;

  // --- Context loss handlers (stored for removal) ---
  private handleContextLost: ((e: Event) => void) | null = null;
  private handleContextRestored: (() => void) | null = null;

  // --- Dummy VAO (required by WebGL2 for draw calls) ---
  private vao: WebGLVertexArrayObject | null = null;

  // ========================================================================
  // Constructor
  // ========================================================================

  /**
   * @param canvas - The canvas element to render into.
   * @param filterMode - Texture filtering: 'nearest' for pixel-perfect,
   *                     'bilinear' for smooth (default: 'bilinear').
   */
  constructor(canvas: HTMLCanvasElement | OffscreenCanvas, filterMode: FilterMode = 'bilinear') {
    this.canvas = canvas;
    this.filterMode = filterMode;
  }

  // ========================================================================
  // Initialisation
  // ========================================================================

  /**
   * Initialise the WebGL2 context, compile shaders, and prepare GPU state.
   * Must be called once before any rendering.
   *
   * @throws {Error} If WebGL2 is not supported or shader compilation fails.
   */
  init(): void {
    if (this.initialized) return;

    // --- Get WebGL2 context ---
    const gl = this.canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true, // needed for readPixels / export
    }) as WebGL2RenderingContext | null;

    if (!gl) {
      throw new Error(
        'WebGL2 is not supported in this browser. ' +
        'Lenticular rendering requires WebGL2.'
      );
    }

    this.gl = gl;

    // --- Context loss / restore handlers ---
    this.handleContextLost = (e: Event) => {
      e.preventDefault();
      this.contextLost = true;
      this.stopPreview();
      console.warn('[LenticularRenderer] WebGL context lost.');
    };

    this.handleContextRestored = () => {
      console.info('[LenticularRenderer] WebGL context restored — reinitialising.');
      this.contextLost = false;
      this.initialized = false;
      try {
        this.init();
        this.createTextures(this.textureCount);
      } catch (err) {
        console.error('[LenticularRenderer] Failed to reinitialise after context restore:', err);
      }
    };

    this.canvas.addEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.addEventListener('webglcontextrestored', this.handleContextRestored);

    // --- Compile & link shaders ---
    this.compileShaders();

    // --- Create empty VAO (WebGL2 requires one bound for draw calls) ---
    this.vao = gl.createVertexArray();

    // --- Default GL state ---
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 1);

    this.initialized = true;
  }

  // ========================================================================
  // Shader compilation
  // ========================================================================

  /**
   * Compile vertex + fragment shaders and link the program.
   * Caches all uniform locations for efficient per-frame updates.
   *
   * @throws {Error} On compilation or link failure with full error log.
   */
  compileShaders(): void {
    const gl = this.requireGL();

    // -- Compile vertex shader --
    const vs = gl.createShader(gl.VERTEX_SHADER)!;
    gl.shaderSource(vs, VERT_SOURCE);
    gl.compileShader(vs);
    if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(vs) ?? 'unknown error';
      gl.deleteShader(vs);
      throw new Error(`Vertex shader compilation failed:\n${log}`);
    }

    // -- Compile fragment shader --
    const fs = gl.createShader(gl.FRAGMENT_SHADER)!;
    gl.shaderSource(fs, FRAG_SOURCE);
    gl.compileShader(fs);
    if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(fs) ?? 'unknown error';
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      throw new Error(`Fragment shader compilation failed:\n${log}`);
    }

    // -- Link program --
    const program = gl.createProgram()!;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program) ?? 'unknown error';
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      throw new Error(`Shader program link failed:\n${log}`);
    }

    // Shaders are linked — we can detach & delete the individual shaders
    gl.detachShader(program, vs);
    gl.detachShader(program, fs);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    // -- Clean up previous program if any --
    if (this.program) {
      gl.deleteProgram(this.program);
    }
    this.program = program;

    // -- Cache uniform locations --
    this.cacheUniformLocations();
  }

  /**
   * Cache all uniform locations from the linked program.
   */
  private cacheUniformLocations(): void {
    const gl = this.requireGL();
    const program = this.requireProgram();

    const names = [
      'u_pitch',
      'u_offset',
      'u_angle',
      'u_num_views',
      'u_stretch',
      'u_lens_orientation',
      'u_video_rotation',
      'u_gamma',
      'u_brightness',
      'u_saturation',
      'u_resolution',
      'u_show_single_view',
      'u_interpolation', // Bug 7 fix: interpolation mode
      'u_tex_size',      // Bug 7 fix: texel size for bicubic taps
      ...Array.from({ length: MAX_VIEWS }, (_, i) => `u_view_tex_${i}`),
    ];

    this.uniformLocations.clear();
    for (const name of names) {
      const loc = gl.getUniformLocation(program, name);
      if (loc !== null) {
        this.uniformLocations.set(name, loc);
      }
    }
  }

  // ========================================================================
  // Texture management
  // ========================================================================

  /**
   * Allocate GPU textures for the specified number of views.
   * Any previously allocated textures are released first.
   *
   * @param numViews - Number of view textures to create (1–6).
   * @throws {Error} If numViews is out of range.
   */
  createTextures(numViews: number): void {
    if (numViews < 1 || numViews > MAX_VIEWS) {
      throw new Error(`numViews must be 1–${MAX_VIEWS}, got ${numViews}`);
    }

    const gl = this.requireGL();

    // Release any existing textures
    this.deleteTextures();

    this.textureCount = numViews;
    this.viewTextures = new Array(numViews).fill(null);

    const filter =
      this.filterMode === 'nearest' ? gl.NEAREST : gl.LINEAR;
      // NOTE: 'bicubic' still uses LINEAR at the GPU sampler level;
      // the bicubic kernel is implemented manually in the shader.

    for (let i = 0; i < numViews; i++) {
      const tex = gl.createTexture();
      if (!tex) throw new Error(`Failed to create texture for view ${i}`);

      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, tex);

      // Clamp to edge — lenticular textures should not wrap
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);

      // Upload a 1×1 transparent pixel as placeholder
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        1,
        1,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        new Uint8Array([0, 0, 0, 255])
      );

      this.viewTextures[i] = tex;
    }
  }

  /**
   * Upload new pixel data to a view texture from a video, canvas, or image.
   *
   * @param index - View index (0-based).
   * @param source - The source to upload (HTMLVideoElement, HTMLCanvasElement,
   *                 HTMLImageElement, ImageData, ImageBitmap, OffscreenCanvas).
   * @throws {Error} If the index is out of range or textures haven't been created.
   */
  updateViewTexture(index: number, source: TextureSource): void {
    if (index < 0 || index >= this.textureCount) {
      throw new Error(
        `View index ${index} out of range (0–${this.textureCount - 1})`
      );
    }

    const gl = this.requireGL();
    const tex = this.viewTextures[index];
    if (!tex) {
      throw new Error(`Texture for view ${index} is null — call createTextures() first`);
    }

    // ── MAX_TEXTURE_SIZE guard (Cenário E do relatório) ─────────────────────────
    const maxTexSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    const srcW = (source as HTMLVideoElement).videoWidth
              || (source as HTMLCanvasElement).width
              || (source as ImageData).width
              || 0;
    const srcH = (source as HTMLVideoElement).videoHeight
              || (source as HTMLCanvasElement).height
              || (source as ImageData).height
              || 0;
    if (srcW > maxTexSize || srcH > maxTexSize) {
      throw new Error(
        `Source ${srcW}×${srcH}px excede MAX_TEXTURE_SIZE=${maxTexSize}px desta GPU. ` +
        `Reduza a resolução do vídeo para ${maxTexSize}px ou menos em cada dimensão.`
      );
    }

    gl.activeTexture(gl.TEXTURE0 + index);
    gl.bindTexture(gl.TEXTURE_2D, tex);

    // For HTMLVideoElement, skip update if video isn't ready
    if (source instanceof HTMLVideoElement) {
      if (source.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
        return; // not enough data to upload — silently skip
      }
    }

    // texImage2D accepts all our source types directly
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      source as TexImageSource
    );

    // Bug 7 fix: update texSize for bicubic shader taps
    // Use the actual source dimensions; fall back to canvas dims for safety.
    const w = srcW || this.canvas.width;
    const h = srcH || this.canvas.height;
    if (w > 0 && h > 0) {
      this.uniforms.texSize = [1 / w, 1 / h];
    }
  }

  /**
   * Returns the GPU's maximum supported texture dimension in pixels.
   * Call this before uploading large textures or starting export to
   * verify that the output resolution doesn’t exceed hardware limits.
   */
  getMaxTextureSize(): number {
    if (!this.gl) return 4096; // conservative fallback before init
    return this.gl.getParameter(this.gl.MAX_TEXTURE_SIZE) as number;
  }


  /**
   * Change the texture filtering mode and re-apply to all existing textures.
   * For 'bicubic', GPU sampler remains LINEAR (the kernel runs in the shader).
   */
  setFilterMode(mode: FilterMode): void {
    this.filterMode = mode;
    // Map to GPU filter: nearest for 'nearest', LINEAR for bilinear/bicubic
    const glFilter = mode === 'nearest' ? WebGL2RenderingContext.NEAREST : WebGL2RenderingContext.LINEAR;

    // Update the interpolation uniform so the shader knows which path to take
    this.uniforms.interpolation = mode === 'nearest' ? 0 : mode === 'bicubic' ? 2 : 1;

    if (!this.gl) return;
    const gl = this.gl;

    for (let i = 0; i < this.textureCount; i++) {
      const tex = this.viewTextures[i];
      if (!tex) continue;
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, glFilter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, glFilter);
    }
  }

  /** Delete all view textures. */
  private deleteTextures(): void {
    if (!this.gl) return;
    for (const tex of this.viewTextures) {
      if (tex) this.gl.deleteTexture(tex);
    }
    this.viewTextures = [];
    this.textureCount = 0;
  }

  // ========================================================================
  // Uniforms
  // ========================================================================

  /**
   * Update interlace uniforms. Accepts a partial object — only provided
   * fields are updated; the rest keep their current values.
   *
   * @param params - Partial set of interlace parameters.
   */
  setUniforms(params: Partial<InterlaceUniforms>): void {
    Object.assign(this.uniforms, params);
  }

  /**
   * Push all current uniform values to the GPU. Called automatically by
   * render(), but can be called manually if needed.
   */
  private uploadUniforms(): void {
    const gl = this.requireGL();
    const program = this.requireProgram();
    gl.useProgram(program);

    const u = this.uniforms;
    const loc = (name: string) => this.uniformLocations.get(name) ?? null;

    // Lenticular parameters
    const pitchLoc = loc('u_pitch');
    if (pitchLoc) gl.uniform1f(pitchLoc, u.pitch);

    const offsetLoc = loc('u_offset');
    if (offsetLoc) gl.uniform1f(offsetLoc, u.offset);

    const angleLoc = loc('u_angle');
    if (angleLoc) gl.uniform1f(angleLoc, u.angle);

    const numViewsLoc = loc('u_num_views');
    if (numViewsLoc) gl.uniform1i(numViewsLoc, u.numViews);

    const stretchLoc = loc('u_stretch');
    if (stretchLoc) gl.uniform1f(stretchLoc, u.stretch);

    const lensOrientationLoc = loc('u_lens_orientation');
    if (lensOrientationLoc !== null) gl.uniform1i(lensOrientationLoc, u.lensOrientation);

    const videoRotationLoc = loc('u_video_rotation');
    if (videoRotationLoc !== null) gl.uniform1i(videoRotationLoc, u.videoRotation);

    // Image adjustments
    const gammaLoc = loc('u_gamma');
    if (gammaLoc) gl.uniform1f(gammaLoc, u.gamma);

    const brightnessLoc = loc('u_brightness');
    if (brightnessLoc) gl.uniform1f(brightnessLoc, u.brightness);

    const saturationLoc = loc('u_saturation');
    if (saturationLoc) gl.uniform1f(saturationLoc, u.saturation);

    // Resolution
    const resolutionLoc = loc('u_resolution');
    if (resolutionLoc) {
      gl.uniform2f(resolutionLoc, this.canvas.width, this.canvas.height);
    }

    // Debug view
    const singleViewLoc = loc('u_show_single_view');
    if (singleViewLoc) gl.uniform1i(singleViewLoc, u.showSingleView);

    // Bug 7 fix: interpolation mode + texel size for bicubic
    const interpolLoc = loc('u_interpolation');
    if (interpolLoc !== null) gl.uniform1i(interpolLoc, u.interpolation);

    const texSizeLoc = loc('u_tex_size');
    if (texSizeLoc) gl.uniform2f(texSizeLoc, u.texSize[0], u.texSize[1]);

    // Texture units
    for (let i = 0; i < MAX_VIEWS; i++) {
      const texLoc = loc(`u_view_tex_${i}`);
      if (texLoc) gl.uniform1i(texLoc, i);
    }
  }

  // ========================================================================
  // Rendering
  // ========================================================================

  /**
   * Render one interlaced frame. Updates the viewport, uploads uniforms,
   * binds textures, and draws the fullscreen quad.
   *
   * Safe to call when the context is lost — will no-op silently.
   */
  render(): void {
    if (this.contextLost || !this.gl || !this.program || !this.vao) return;

    const gl = this.gl;

    // NOTE: syncCanvasSize() is NOT called here automatically.
    // The component that owns the canvas is responsible for setting
    // canvas.width / canvas.height before calling render().
    // This avoids conflicts when the component explicitly controls resolution.

    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.useProgram(this.program);
    this.uploadUniforms();

    // Bind textures to their units
    for (let i = 0; i < this.textureCount; i++) {
      const tex = this.viewTextures[i];
      if (tex) {
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, tex);
      }
    }

    // Draw fullscreen quad (4 vertices from vertex ID, no buffer needed)
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
  }

  /**
   * Render a single frame for export purposes. Unlike the preview loop,
   * this calls render() once and flushes the pipeline.
   */
  renderFrame(): void {
    this.render();
    this.gl?.flush();
  }

  // ========================================================================
  // Preview loop
  // ========================================================================

  /**
   * Start the continuous preview rendering loop via requestAnimationFrame.
   * Each frame calls render() then schedules the next frame.
   *
   * @param onBeforeRender - Optional callback invoked before each frame,
   *   useful for updating video textures.
   */
  startPreview(onBeforeRender?: () => void): void {
    if (this.previewing) return;
    this.previewing = true;

    const loop = () => {
      if (!this.previewing) return;
      onBeforeRender?.();
      this.render();
      this.rafId = requestAnimationFrame(loop);
    };

    this.rafId = requestAnimationFrame(loop);
  }

  /** Stop the preview rendering loop. */
  stopPreview(): void {
    this.previewing = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  // ========================================================================
  // Pixel readback (for export)
  // ========================================================================

  /**
   * Read the current framebuffer contents as ImageData.
   * Call renderFrame() first to ensure the latest frame is rendered.
   *
   * The returned ImageData has its Y-axis flipped to match the canvas
   * coordinate system (WebGL reads bottom-to-top).
   *
   * @returns ImageData containing the RGBA pixel contents.
   */
  readPixels(): ImageData {
    const gl = this.requireGL();
    const w = gl.drawingBufferWidth;
    const h = gl.drawingBufferHeight;

    const pixels = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);

    // Flip Y — WebGL reads bottom-up, ImageData is top-down
    const rowBytes = w * 4;
    const flipped = new Uint8ClampedArray(pixels.length);
    for (let y = 0; y < h; y++) {
      const srcOffset = y * rowBytes;
      const dstOffset = (h - 1 - y) * rowBytes;
      flipped.set(pixels.subarray(srcOffset, srcOffset + rowBytes), dstOffset);
    }

    return new ImageData(flipped, w, h);
  }

  // ========================================================================
  // Canvas resize
  // ========================================================================

  /**
   * Sync the canvas drawing-buffer dimensions with its CSS layout dimensions
   * (accounts for devicePixelRatio for sharp rendering on HiDPI displays).
   * Only reallocates if the size actually changed.
   *
   * @param dpr - Device pixel ratio override (defaults to window.devicePixelRatio).
   */
  syncCanvasSize(dpr?: number): void {
    if (!('clientWidth' in this.canvas)) return; // OffscreenCanvas doesn't have clientWidth
    
    const ratio = dpr ?? (typeof window !== 'undefined' ? window.devicePixelRatio : 1);
    const displayW = Math.floor((this.canvas as HTMLCanvasElement).clientWidth * ratio);
    const displayH = Math.floor((this.canvas as HTMLCanvasElement).clientHeight * ratio);

    if (this.canvas.width !== displayW || this.canvas.height !== displayH) {
      this.canvas.width = displayW;
      this.canvas.height = displayH;
    }
  }

  /**
   * Explicitly set the canvas resolution (useful for export at a specific size).
   *
   * @param width  - Desired width in pixels.
   * @param height - Desired height in pixels.
   */
  setResolution(width: number, height: number): void {
    this.canvas.width = width;
    this.canvas.height = height;
  }

  // ========================================================================
  // State inspection
  // ========================================================================

  /** Get a readonly snapshot of the renderer's current state. */
  getState(): RendererState {
    return {
      isInitialized: this.initialized,
      isContextLost: this.contextLost,
      isPreviewing: this.previewing,
      textureCount: this.textureCount,
      canvasWidth: this.canvas.width,
      canvasHeight: this.canvas.height,
      uniforms: { ...this.uniforms },
    };
  }

  /** Returns true if the renderer is initialized and ready to render. */
  get isReady(): boolean {
    return this.initialized && !this.contextLost;
  }

  // ========================================================================
  // Cleanup
  // ========================================================================

  /**
   * Release all GPU resources and event listeners. The renderer cannot be
   * used after calling dispose() — create a new instance if needed.
   */
  dispose(): void {
    this.stopPreview();

    if (this.gl) {
      this.deleteTextures();

      if (this.program) {
        this.gl.deleteProgram(this.program);
        this.program = null;
      }

      if (this.vao) {
        this.gl.deleteVertexArray(this.vao);
        this.vao = null;
      }
    }

    // Remove event listeners
    if (this.handleContextLost) {
      this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
      this.handleContextLost = null;
    }
    if (this.handleContextRestored) {
      this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);
      this.handleContextRestored = null;
    }

    this.uniformLocations.clear();
    this.gl = null;
    this.initialized = false;
  }

  // ========================================================================
  // Private helpers
  // ========================================================================

  /** Get the GL context or throw if unavailable. */
  private requireGL(): WebGL2RenderingContext {
    if (!this.gl) {
      throw new Error('WebGL2 context not available — call init() first.');
    }
    if (this.contextLost) {
      throw new Error('WebGL context is currently lost.');
    }
    return this.gl;
  }

  /** Get the compiled program or throw if unavailable. */
  private requireProgram(): WebGLProgram {
    if (!this.program) {
      throw new Error('Shader program not available — call compileShaders() first.');
    }
    return this.program;
  }
}
