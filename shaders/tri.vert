#version 450
// Triangle lane (phase 11): per-vertex pos(x,y) color(r,g,b,a)
// clip(x,y,w,h) edge(d0,d1,d2), 13 floats per vertex, triangle
// list. Vector icons are triangulated on the CPU (stroke quads
// + fill fans) and drawn through this lane; no instancing, no
// texture.
//
// Analytic AA: the producer expands each vertex outward so
// every edge line sits 1px inside the rasterized triangle
// (miter clamped, see tri_lane_expand in src/gpu.velo) and
// stores, per vertex, the signed distance in px from that
// expanded vertex to each original edge line (edge i is the
// line opposite vertex i, positive inside). Signed distance to
// a line is affine, so interpolation gives the exact distance
// to every edge at each fragment; the fragment shader turns
// the nearest-edge distance into linear coverage. The old
// 10-float format could not carry this: a vertex shader sees
// only its own vertex, so neither the expansion direction nor
// the edge distances are derivable on the GPU.
layout(location = 0) in vec2 pos;
layout(location = 1) in vec4 color;
layout(location = 2) in vec4 clip;
layout(location = 3) in vec3 edge;
layout(push_constant) uniform PC { vec2 viewport; } pc;
layout(location = 0) out vec4 v_color;
layout(location = 1) out vec4 v_clip;
layout(location = 2) out vec3 v_edge;
void main() {
    vec2 ndc = pos / pc.viewport * 2.0 - 1.0;
    gl_Position = vec4(ndc, 0.0, 1.0);
    v_color = color;
    v_clip = clip;
    v_edge = edge;
}
