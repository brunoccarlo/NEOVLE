#version 300 es
precision highp float;
precision highp int;

// ============================================================================
// interlace.frag — Lenticular Interlacing Fragment Shader
// ============================================================================
// Interlaces up to 6 video views for lenticular display. Each horizontal
// lenticule spans `u_pitch` pixels and is divided equally among the views.
// The shader determines which view to sample for each output pixel based on
// the pixel's phase position within its lenticule.
//
// Sub-pixel pitch is handled naturally through float arithmetic — no rounding
// or integer quantization is needed.
// ============================================================================

// --- View textures (one per view, up to 6) ---
uniform sampler2D u_view_tex_0;
uniform sampler2D u_view_tex_1;
uniform sampler2D u_view_tex_2;
uniform sampler2D u_view_tex_3;
uniform sampler2D u_view_tex_4;
uniform sampler2D u_view_tex_5;

// --- Lenticular parameters ---
uniform float u_pitch;          // Lenticule width in pixels (can be fractional)
uniform float u_offset;         // Horizontal offset in pixels for alignment
uniform float u_angle;          // Lenticule slant angle in radians (0 = vertical)
uniform int   u_num_views;      // Number of active views (1–6)
uniform float u_stretch;        // Horizontal stretch factor (default 1.0)
uniform int   u_lens_orientation; // 0 = vertical (X axis), 1 = horizontal (Y axis)
uniform int   u_video_rotation;   // 0 = 0°, 1 = 90° CW, 2 = 90° CCW, 3 = 180°

// --- Image adjustments ---
uniform float u_gamma;          // Gamma correction exponent (default 1.0)
uniform float u_brightness;     // Brightness multiplier (default 1.0)
uniform float u_saturation;     // Saturation multiplier (default 1.0, 0 = grayscale)

// --- Canvas info ---
uniform vec2  u_resolution;     // Canvas size in pixels (width, height)

// --- Debug / preview ---
uniform int   u_show_single_view; // -1 = interlace all, 0–5 = isolate one view

in vec2 v_texcoord;
out vec4 fragColor;

// ============================================================================
// Helper: sample the correct view texture by index
// ============================================================================
// WebGL2 / GLSL ES 3.00 does not allow indexing sampler arrays with a
// runtime variable, so we use an explicit if-else chain. The compiler will
// typically optimize this into a jump table.
// ============================================================================
vec4 sampleView(int idx, vec2 uv) {
    if (idx == 0) return texture(u_view_tex_0, uv);
    if (idx == 1) return texture(u_view_tex_1, uv);
    if (idx == 2) return texture(u_view_tex_2, uv);
    if (idx == 3) return texture(u_view_tex_3, uv);
    if (idx == 4) return texture(u_view_tex_4, uv);
    if (idx == 5) return texture(u_view_tex_5, uv);
    return vec4(0.0); // fallback — should never reach here
}

// ============================================================================
// Helper: RGB ↔ luminance for saturation adjustment
// ============================================================================
float luminance(vec3 c) {
    return dot(c, vec3(0.2126, 0.7152, 0.0722)); // Rec. 709 coefficients
}

void main() {
    // 1. Absolute pixel coordinate of this fragment
    vec2 px = v_texcoord * u_resolution;

    // 2. Apply lenticule slant angle, orientation, and compute center anchor
    //
    //    The center anchor ensures that the sub-pixel rounding error inevitable
    //    with fractional pitch is distributed symmetrically toward both edges of
    //    the display (where it is least perceptible), instead of accumulating
    //    progressively from the top-left corner.
    float adjusted_coord;
    float center_anchor;
    if (u_lens_orientation == 1) {
        // Horizontal lenses — pattern repeats along the Y axis
        adjusted_coord = px.y;
        center_anchor  = u_resolution.y * 0.5;
        if (u_angle != 0.0) {
            adjusted_coord += px.x * tan(u_angle);
        }
    } else {
        // Vertical lenses — pattern repeats along the X axis
        adjusted_coord = px.x;
        center_anchor  = u_resolution.x * 0.5;
        if (u_angle != 0.0) {
            adjusted_coord += px.y * tan(u_angle);
        }
    }

    // 3. Apply stretch (applied to the axis perpendicular to lenses)
    adjusted_coord *= u_stretch;

    // 4. Determine view index via per-lenticule integer slot
    //
    //    Instead of fract(coord/pitch) * numViews — which accumulates floating-
    //    point drift across the full width/height of the frame — we:
    //      a) Translate to center-relative coordinates (coord_c).
    //      b) Find the integer lenticule index with floor() — no drift between
    //         lenticules, only the unavoidable sub-pixel remainder within one.
    //      c) Recover the exact intra-lenticule position by subtraction.
    //      d) Divide that [0, pitch) range uniformly into numViews slots.
    //
    //    This guarantees every lenticule produces stripes of identical width
    //    regardless of fractional pitch or view count. Any residual rounding
    //    adjustment occurs at the extreme edges of the display.
    float coord_c    = (adjusted_coord + u_offset) - center_anchor;
    float lens_idx   = floor(coord_c / u_pitch);
    float lens_start = lens_idx * u_pitch;
    float within     = coord_c - lens_start;   // position in [0, pitch)
    int view_index   = int(within * float(u_num_views) / u_pitch);

    // 5. Clamp to valid range (safety against floating-point edge cases)
    view_index = clamp(view_index, 0, u_num_views - 1);

    // 6. Override if previewing a single view
    if (u_show_single_view >= 0) {
        view_index = clamp(u_show_single_view, 0, u_num_views - 1);
    }

    // 7. Rotate video texture coordinates if needed
    vec2 sampled_uv = v_texcoord;
    if (u_video_rotation == 1) {
        // 90 deg clockwise
        sampled_uv = vec2(v_texcoord.y, 1.0 - v_texcoord.x);
    } else if (u_video_rotation == 2) {
        // 90 deg counter-clockwise
        sampled_uv = vec2(1.0 - v_texcoord.y, v_texcoord.x);
    } else if (u_video_rotation == 3) {
        // 180 deg
        sampled_uv = vec2(1.0 - v_texcoord.x, 1.0 - v_texcoord.y);
    }

    // 8. Sample the view texture at the rotated texcoord
    vec4 color = sampleView(view_index, sampled_uv);

    // 9. Apply gamma correction (linearize → adjust → re-encode)
    //    gamma < 1 brightens midtones, gamma > 1 darkens them
    if (u_gamma != 1.0) {
        color.rgb = pow(max(color.rgb, vec3(0.0)), vec3(1.0 / u_gamma));
    }

    // 10. Apply brightness
    color.rgb *= u_brightness;

    // 11. Apply saturation
    if (u_saturation != 1.0) {
        float lum = luminance(color.rgb);
        color.rgb = mix(vec3(lum), color.rgb, u_saturation);
    }

    // 12. Clamp to valid range and output
    fragColor = vec4(clamp(color.rgb, 0.0, 1.0), color.a);
}
