#version 450
layout(set = 0, binding = 0) uniform sampler2D image_tex;
layout(location = 0) in vec4 v_color;
layout(location = 1) in vec2 v_uv;
layout(location = 2) in vec4 v_clip;
layout(location = 3) in vec4 v_uv_rect;
layout(location = 0) out vec4 out_color;
// Exact sRGB decode (piecewise) for the tint colour, matching
// the hardware encode of the R8G8B8A8_SRGB attachment; see
// quad.frag. Texture pixels are decoded by the texture format.
vec3 srgb_decode(vec3 c) {
    c = clamp(c, vec3(0.0), vec3(1.0));
    return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)),
               step(vec3(0.04045), c));
}
void main() {
    // Glass composite (phase 11): uv_rect.w < 0 marks a backdrop
    // blur instance instead of a plain image. uv_rect.x is the
    // corner radius, uv_rect.y the hairline border width,
    // uv_rect.z the blur radius in pixels; rect/clip carry the
    // glass rect and color is the tint (rgb, a = tint strength).
    // The bound texture is the rendered backdrop scene; sampling
    // is by fragment position, so the glass shows what is behind
    // it, blurred by a 5x5 Gaussian tap grid scaled to the
    // radius. Drawn over the sharp backdrop in the composite
    // pass; AA coverage lets the sharp scene show at corners.
    if (v_uv_rect.w < 0.0) {
        vec2 p = gl_FragCoord.xy;
        vec2 half_size = v_clip.zw * 0.5;
        vec2 local = p - (v_clip.xy + half_size);
        float cr = clamp(v_uv_rect.x, 0.0,
                         min(v_clip.z, v_clip.w) * 0.5);
        vec2 q = abs(local) - (half_size - vec2(cr));
        float d = length(max(q, vec2(0.0))) +
                  min(max(q.x, q.y), 0.0) - cr;
        // Linear coverage, same ramp as the quad lane (no
        // smoothstep remap, no width floor); the vertex shader
        // expands glass instances by 1px so the fringe is not
        // clipped by rasterization.
        float aa = max(fwidth(d), 0.0001);
        float cov = clamp(0.5 - d / aa, 0.0, 1.0);
        if (cov <= 0.0) {
            discard;
        }
        vec2 tex_size = vec2(textureSize(image_tex, 0));
        float radius = max(v_uv_rect.z, 0.0);
        vec3 blurred = vec3(0.0);
        float wsum = 0.0;
        for (int j = -2; j <= 2; j++) {
            for (int i = -2; i <= 2; i++) {
                vec2 off = vec2(float(i), float(j)) *
                           (radius * 0.5);
                float wgt = exp(-float(i * i + j * j) * 0.35);
                blurred += texture(image_tex,
                                   (p + off) / tex_size).rgb * wgt;
                wsum += wgt;
            }
        }
        blurred /= wsum;
        // Tint: mix the blurred backdrop toward the tint colour
        // (linear) by color.a, like a frosted pane.
        vec3 lin = mix(blurred, srgb_decode(v_color.rgb),
                       clamp(v_color.a, 0.0, 1.0));
        // Hairline edge: brighten the ring inside the border
        // width toward white, same AA width as the coverage.
        float bw = max(v_uv_rect.y, 0.0);
        if (bw > 0.0) {
            float ring = clamp(0.5 + (d + bw) / aa, 0.0, 1.0);
            lin = mix(lin, vec3(1.0), ring * 0.35);
        }
        out_color = vec4(lin * cov, cov);
        return;
    }
    // Per-instance rectangular clip, same contract as the quad
    // and glyph lanes: w or h <= 0 means no clip.
    if (v_clip.z > 0.0 && v_clip.w > 0.0) {
        vec2 p = gl_FragCoord.xy;
        if (p.x < v_clip.x || p.y < v_clip.y ||
            p.x >= v_clip.x + v_clip.z || p.y >= v_clip.y + v_clip.w) {
            discard;
        }
    }
    vec4 tex = texture(image_tex, v_uv);
    // Image pixels are RGBA8 sRGB; the texture format decodes them
    // to linear. Tint colors are sRGB 0..1. Output linear
    // premultiplied into an sRGB attachment, identical to the
    // D3D12 image lane.
    float a = v_color.a * tex.a;
    vec3 lin = srgb_decode(v_color.rgb) * tex.rgb;
    out_color = vec4(lin * a, a);
}
