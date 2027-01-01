#version 450
layout(set = 0, binding = 0) uniform sampler2D atlas;
layout(location = 0) in vec4 v_color;
layout(location = 1) in vec2 v_uv;
layout(location = 2) in vec4 v_clip;
layout(location = 0) out vec4 out_color;
// Exact sRGB decode (piecewise), matching the hardware encode
// of the R8G8B8A8_SRGB attachment; see quad.frag.
vec3 srgb_decode(vec3 c) {
    c = clamp(c, vec3(0.0), vec3(1.0));
    return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)),
               step(vec3(0.04045), c));
}
void main() {
    // Per-instance rectangular clip, same contract as the quad
    // lane: w or h <= 0 means no clip.
    if (v_clip.z > 0.0 && v_clip.w > 0.0) {
        vec2 p = gl_FragCoord.xy;
        if (p.x < v_clip.x || p.y < v_clip.y ||
            p.x >= v_clip.x + v_clip.z || p.y >= v_clip.y + v_clip.w) {
            discard;
        }
    }
    float coverage = texture(atlas, v_uv).r;
    // Glyph contrast correction (phase 28, light theme): raw
    // coverage blended in linear space washes dark-on-light
    // stems out (a 50% edge pixel of black text on white
    // reads 188, far lighter than the perceived stem edge).
    // Remap coverage a -> a*(k+1)/(a*k+1), a rational curve
    // fixing 0 and 1 and lifting the midtones (a=0.5,
    // k=1.2 -> 0.69; a=0.25 -> 0.42). k scales with the
    // darkness of the foreground (sRGB luminance): full
    // 1.2 for black text, ~0 for white text, so light text
    // on dark (dark theme) is unchanged. Applied to
    // coverage only, before color.a, so intentionally
    // translucent text keeps its alpha proportion.
    float fg_lum = dot(clamp(v_color.rgb, vec3(0.0), vec3(1.0)),
                       vec3(0.2126, 0.7152, 0.0722));
    float k = 1.2 * clamp(1.0 - fg_lum, 0.0, 1.0);
    coverage = coverage * (k + 1.0) / (coverage * k + 1.0);
    // Lane colors are sRGB 0..1. Output linear premultiplied into
    // an sRGB attachment so glyph coverage blends in linear space
    // and hardware encodes back -- identical to the D3D12 lane.
    float a = v_color.a * coverage;
    vec3 lin = srgb_decode(v_color.rgb);
    out_color = vec4(lin * a, a);
}
