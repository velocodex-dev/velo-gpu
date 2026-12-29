#version 450
layout(set = 0, binding = 0) uniform sampler2D image_tex;
layout(location = 0) in vec4 v_color;
layout(location = 1) in vec2 v_uv;
layout(location = 0) out vec4 out_color;
void main() {
    vec4 tex = texture(image_tex, v_uv);
    // Image pixels are RGBA8 sRGB; the texture format decodes them
    // to linear. Tint colors are sRGB 0..1. Output linear
    // premultiplied into an sRGB attachment, identical to the
    // D3D12 image lane.
    float a = v_color.a * tex.a;
    vec3 lin = pow(clamp(v_color.rgb, vec3(0.0), vec3(1.0)), vec3(2.2)) * tex.rgb;
    out_color = vec4(lin * a, a);
}
