#version 450
layout(location = 0) in vec4 v_color;
layout(location = 1) in vec4 v_clip;
layout(location = 2) in vec3 v_edge;
layout(location = 0) out vec4 out_color;
// Exact sRGB decode (piecewise); see quad.frag.
vec3 srgb_decode(vec3 c) {
    c = clamp(c, vec3(0.0), vec3(1.0));
    return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)),
               step(vec3(0.04045), c));
}
void main() {
    // Analytic edge coverage from the interpolated signed
    // edge distances (see tri.vert): d is the distance to the
    // nearest original edge, positive inside, and the ramp is
    // the same linear form as the quad lane. The producer's
    // 1px expansion gives the outside half of the ramp raster
    // area. Shared edges between abutting triangles AA on
    // both sides (a faint seam is possible on solid fills);
    // marking boundary-only edges would need producer API the
    // lane does not have.
    float d = min(min(v_edge.x, v_edge.y), v_edge.z);
    float cov = clamp(0.5 + d / max(fwidth(d), 0.0001), 0.0, 1.0);
    // Per-vertex rectangular clip, same contract as the quad
    // lane: w or h <= 0 means no clip; otherwise SDF coverage
    // so fractional clip edges AA too.
    if (v_clip.z > 0.0 && v_clip.w > 0.0) {
        vec2 p = gl_FragCoord.xy;
        vec2 cl = p - (v_clip.xy + v_clip.zw * 0.5);
        vec2 cq = abs(cl) - v_clip.zw * 0.5;
        float cd = length(max(cq, vec2(0.0))) +
                   min(max(cq.x, cq.y), 0.0);
        float clip_cov = clamp(0.5 - cd / max(fwidth(cd), 0.0001),
                               0.0, 1.0);
        cov *= clip_cov;
    }
    if (cov <= 0.0) {
        discard;
    }
    float a = v_color.a * cov;
    vec3 lin = srgb_decode(v_color.rgb);
    out_color = vec4(lin * a, a);
}
