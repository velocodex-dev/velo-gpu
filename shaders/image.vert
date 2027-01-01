#version 450
layout(location = 0) in vec4 rect;
layout(location = 1) in vec4 uv_rect;
layout(location = 2) in vec4 color;
layout(location = 3) in vec4 clip;
layout(push_constant) uniform PC { vec2 viewport; } pc;
layout(location = 0) out vec4 v_color;
layout(location = 1) out vec2 v_uv;
layout(location = 2) out vec4 v_clip;
layout(location = 3) out vec4 v_uv_rect;
void main() {
    int i = gl_VertexIndex;
    vec2 c = vec2((i == 1 || i == 3 || i == 4) ? 1.0 : 0.0,
                  (i == 2 || i == 4 || i == 5) ? 1.0 : 0.0);
    // Glass instances (uv_rect.w < 0, see image.frag) expand
    // by 1 device px so their SDF coverage fringe rasterizes;
    // the glass path samples by fragment position, so the
    // extrapolated v_uv is unused there. Plain images keep
    // their exact rect (texture edge, no SDF coverage).
    float expand = (uv_rect.w < 0.0) ? 1.0 : 0.0;
    vec2 pos = rect.xy + c * rect.zw + (c * 2.0 - 1.0) * expand;
    vec2 ndc = pos / pc.viewport * 2.0 - 1.0;
    gl_Position = vec4(ndc, 0.0, 1.0);
    v_color = color;
    v_uv = mix(uv_rect.xy, uv_rect.zw, c);
    v_clip = clip;
    v_uv_rect = uv_rect;
}
