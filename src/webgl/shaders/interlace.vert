#version 300 es
// ============================================================================
// interlace.vert — Fullscreen Quad Vertex Shader
// ============================================================================
// Generates a fullscreen triangle-strip quad from gl_VertexID (0..3).
// No vertex buffer required — just call glDrawArrays(TRIANGLE_STRIP, 0, 4).
//
// Vertex layout (CCW triangle-strip):
//   ID 0 → (-1, -1)  bottom-left
//   ID 1 → ( 1, -1)  bottom-right
//   ID 2 → (-1,  1)  top-left
//   ID 3 → ( 1,  1)  top-right
// ============================================================================

out vec2 v_texcoord;

void main() {
    // Generate quad positions from vertex ID
    float x = float((gl_VertexID & 1) * 2 - 1);  // -1 or 1
    float y = float((gl_VertexID >> 1) * 2 - 1);  // -1 or 1

    // Map clip-space [-1,1] to UV [0,1]
    v_texcoord = vec2(x, y) * 0.5 + 0.5;

    gl_Position = vec4(x, y, 0.0, 1.0);
}
