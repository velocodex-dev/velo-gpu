#version 450
layout(location = 0) in vec4 v_color;
layout(location = 1) in vec2 v_local;
layout(location = 2) in vec2 v_half;
layout(location = 3) in float v_radius;
layout(location = 0) out vec4 out_color;
void main() {
    vec2 q = abs(v_local) - (v_half - vec2(v_radius));
    float d = length(max(q, vec2(0.0))) - v_radius;
    // Derivative-width AA + smoothstep, same as the D3D12 lane:
    // one screen pixel ramp at any slope, crisp mid coverage.
    float aa = max(fwidth(d), 0.75);
    float cov = clamp(0.5 - d / aa, 0.0, 1.0);
    cov = cov * cov * (3.0 - 2.0 * cov);
    // Lane colors are sRGB 0..1. Output linear premultiplied into
    // an sRGB attachment so coverage blends in linear space and
    // hardware encodes back -- identical to the D3D12 pipeline.
    float a = v_color.a * cov;
    vec3 lin = pow(clamp(v_color.rgb, vec3(0.0), vec3(1.0)), vec3(2.2));
    out_color = vec4(lin * a, a);
}
