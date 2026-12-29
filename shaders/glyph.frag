#version 450
layout(set = 0, binding = 0) uniform sampler2D atlas;
layout(location = 0) in vec4 v_color;
layout(location = 1) in vec2 v_uv;
layout(location = 0) out vec4 out_color;
void main() {
    float coverage = texture(atlas, v_uv).r;
    // Lane colors are sRGB 0..1. Output linear premultiplied into
    // an sRGB attachment so glyph coverage blends in linear space
    // and hardware encodes back -- identical to the D3D12 lane.
    float a = v_color.a * coverage;
    vec3 lin = pow(clamp(v_color.rgb, vec3(0.0), vec3(1.0)), vec3(2.2));
    out_color = vec4(lin * a, a);
}
