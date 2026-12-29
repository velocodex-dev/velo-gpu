#version 450
layout(location = 0) in vec4 rect;
layout(location = 1) in vec4 color;
layout(location = 2) in vec2 misc;
layout(push_constant) uniform PC { vec2 viewport; } pc;
layout(location = 0) out vec4 v_color;
layout(location = 1) out vec2 v_local;
layout(location = 2) out vec2 v_half;
layout(location = 3) out float v_radius;
void main() {
    int i = gl_VertexIndex;
    vec2 c = vec2((i == 1 || i == 3 || i == 4) ? 1.0 : 0.0,
                  (i == 2 || i == 4 || i == 5) ? 1.0 : 0.0);
    vec2 pos = rect.xy + c * rect.zw;
    vec2 ndc = pos / pc.viewport * 2.0 - 1.0;
    gl_Position = vec4(ndc, 0.0, 1.0);
    v_color = color;
    v_local = (c - 0.5) * rect.zw;
    v_half = rect.zw * 0.5;
    v_radius = misc.x;
}
