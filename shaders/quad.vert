#version 450
layout(location = 0) in vec4 rect;
layout(location = 1) in vec4 color;
layout(location = 2) in vec2 misc;
layout(location = 3) in vec4 color2;
layout(location = 4) in vec4 params;
layout(location = 5) in vec4 clip;
layout(push_constant) uniform PC { vec2 viewport; } pc;
layout(location = 0) out vec4 v_color;
layout(location = 1) out vec2 v_local;
layout(location = 2) out vec2 v_half;
layout(location = 3) out float v_radius;
layout(location = 4) out vec4 v_color2;
layout(location = 5) out float v_mode;
layout(location = 6) out vec4 v_params;
layout(location = 7) out vec4 v_clip;
void main() {
    int i = gl_VertexIndex;
    vec2 c = vec2((i == 1 || i == 3 || i == 4) ? 1.0 : 0.0,
                  (i == 2 || i == 4 || i == 5) ? 1.0 : 0.0);
    // Expand the raster area by 1 device px on every side so
    // the fragment AA ramp (which reaches 0.5px outside the
    // SDF edge) is not clipped by rasterization at fractional
    // edges. v_half stays the true half-size and v_local stays
    // true local coords (the expanded vertex is 1px beyond
    // +-v_half), so gradient/radial/metal/shadow shading is
    // unchanged; only coverage fades in the fringe. Modes 8
    // (lit card) and 9 (cast shadow) already carry pad/reach
    // room around the card, so they are not expanded.
    int mode = int(misc.y + 0.5);
    float expand = (mode == 8 || mode == 9) ? 0.0 : 1.0;
    vec2 dir = c * 2.0 - 1.0;
    vec2 pos = rect.xy + c * rect.zw + dir * expand;
    vec2 ndc = pos / pc.viewport * 2.0 - 1.0;
    gl_Position = vec4(ndc, 0.0, 1.0);
    v_color = color;
    v_local = (c - 0.5) * rect.zw + dir * expand;
    v_half = rect.zw * 0.5;
    v_radius = misc.x;
    v_color2 = color2;
    v_mode = misc.y;
    v_params = params;
    v_clip = clip;
}
