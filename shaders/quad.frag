#version 450
layout(location = 0) in vec4 v_color;
layout(location = 1) in vec2 v_local;
layout(location = 2) in vec2 v_half;
layout(location = 3) in float v_radius;
layout(location = 4) in vec4 v_color2;
layout(location = 5) in float v_mode;
layout(location = 6) in vec4 v_params;
layout(location = 7) in vec4 v_clip;
layout(location = 0) out vec4 out_color;
// Exact sRGB decode (piecewise), matching the hardware encode
// of the R8G8B8A8_SRGB attachment; a pow(c, 2.2) approximation
// darkens low tones (input 18 read back as 10).
vec3 srgb_decode(vec3 c) {
    c = clamp(c, vec3(0.0), vec3(1.0));
    return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)),
               step(vec3(0.04045), c));
}
// Rounded-rect SDF centred at the origin (mode 9 caster).
float sdf_rr(vec2 p, vec2 half_size, float radius) {
    vec2 q = abs(p) - (half_size - vec2(radius));
    return length(max(q, vec2(0.0))) +
           min(max(q.x, q.y), 0.0) - radius;
}
// Deterministic per-pixel hash for film grain (mode 10).
float fx_hash(vec2 p, float seed) {
    return fract(sin(dot(p, vec2(127.1, 311.7)) +
                     seed * 17.0) * 43758.5453);
}
// Bayer 4x4 ordered-dither threshold in 0..1 (mode 11).
float fx_bayer(vec2 cell) {
    int bx = int(mod(cell.x, 4.0));
    int by = int(mod(cell.y, 4.0));
    float m[16] = float[16](0.0, 8.0, 2.0, 10.0,
                            12.0, 4.0, 14.0, 6.0,
                            3.0, 11.0, 1.0, 9.0,
                            15.0, 7.0, 13.0, 5.0);
    return (m[by * 4 + bx] + 0.5) / 16.0;
}
void main() {
    // Per-instance clip in frame pixels; w or h <= 0 means no
    // clip. params.w is the clip corner radius (phase 11, the
    // former pad slot; stride unchanged): 0 = rectangle,
    // > 0 = rounded rect; both are SDF clips with linear AA
    // coverage folded into cov below.
    float clip_cov = 1.0;
    if (v_clip.z > 0.0 && v_clip.w > 0.0) {
        vec2 p = gl_FragCoord.xy;
        float cr = clamp(v_params.w, 0.0,
                         min(v_clip.z, v_clip.w) * 0.5);
        vec2 cl = p - (v_clip.xy + v_clip.zw * 0.5);
        vec2 cq = abs(cl) - (v_clip.zw * 0.5 - vec2(cr));
        float cd = length(max(cq, vec2(0.0))) +
                   min(max(cq.x, cq.y), 0.0) - cr;
        // Linear coverage, same ramp as the quad edge below:
        // fractional clip edges AA instead of snapping to the
        // pixel-centre test; integer clip edges are unchanged
        // (centres sit 0.5px from the edge, cov 1 inside, 0
        // outside). The 1px vertex expansion gives the fringe
        // raster area even when quad rect == clip rect.
        float caa = max(fwidth(cd), 0.0001);
        clip_cov = clamp(0.5 - cd / caa, 0.0, 1.0);
        if (clip_cov <= 0.0) {
            discard;
        }
    }
    vec2 q = abs(v_local) - (v_half - vec2(v_radius));
    // Rounded-rect SDF with the interior term: without
    // min(max(q.x, q.y), 0.0) the distance is 0 across the whole
    // interior at radius 0, which rendered sharp quads at 50%
    // coverage.
    float d = length(max(q, vec2(0.0))) + min(max(q.x, q.y), 0.0) - v_radius;
    // Derivative-width linear coverage, same as the D3D12
    // lane: cov = clamp(0.5 - d / fwidth(d)) is the analytic
    // pixel-area ramp (exact coverage sum across a fractional
    // edge). No smoothstep remap and no width floor: both
    // narrowed the ramp and biased edge coverage. The max()
    // only guards a zero derivative far from the edge, where
    // cov clamps to 0 or 1 regardless.
    float aa = max(fwidth(d), 0.0001);
    float cov = clamp(0.5 - d / aa, 0.0, 1.0);
    vec4 col = v_color;
    // Modes 1/5 composite the border OVER the fill in
    // premultiplied linear space and bypass the tail below
    // (which would decode an already-linear colour again).
    // premul holds rgb already multiplied by its alpha.
    vec4 premul = vec4(0.0);
    bool premul_done = false;
    int mode = int(v_mode + 0.5);
    // Mode 7 is the glass fallback (translucent fill) for hosts
    // without a backdrop pass; true glass is the image-lane
    // blur composite. It intentionally falls through as fill.
    if (mode == 1) {
        // Fill + inside border: ring of params.x px in color2
        // following the corner radius. d is 0 at the edge and
        // negative inside, so the ring is where d > -border_w,
        // with the same AA width on its inner boundary.
        float bw = max(v_params.x, 0.0);
        float ring = clamp(0.5 + (d + bw) / aa, 0.0, 1.0);
        // Border over fill, premultiplied linear (phase 28):
        // mix(fill, border, ring) interpolated alpha too, so a
        // translucent border (light theme: black at a=0.10)
        // replaced the opaque fill with a=0.10 and the
        // backdrop showed through -- a dark non-monotonic
        // fringe (189..208) at fractional edges instead of
        // the correct 243..252. Compositing keeps the fill
        // under the border: comp = bord_p*ba +
        // fill_p*(1 - bord.a*ba), ba = ring.
        vec4 fill_p = vec4(srgb_decode(v_color.rgb) * v_color.a,
                           v_color.a);
        vec4 bord_p = vec4(srgb_decode(v_color2.rgb) * v_color2.a,
                           v_color2.a);
        premul = bord_p * ring +
                 fill_p * (1.0 - bord_p.a * ring);
        premul_done = true;
    } else if (mode == 2) {
        // Vertical linear gradient, color at the top edge to
        // color2 at the bottom edge, in sRGB space.
        float t = clamp(v_local.y / max(v_half.y * 2.0, 1.0) + 0.5, 0.0, 1.0);
        col = mix(v_color, v_color2, t);
    } else if (mode == 3) {
        // Shadow: soft rounded rect. The caller expanded the rect
        // by blur px and passed radius + blur, so d = 0 sits blur
        // px outside the shadowed box; coverage falls off over
        // blur px either side of that edge (smoothstep), reaching
        // full strength blur px inside it.
        float blur = max(v_params.y, 0.001);
        float s = clamp(0.5 - d / (2.0 * blur), 0.0, 1.0);
        cov = s * s * (3.0 - 2.0 * s);
    } else if (mode == 4) {
        // Radial gradient: color at the centre to color2 at the
        // corners, distance normalized by the half-diagonal, in
        // sRGB space.
        float t = clamp(length(v_local) / max(length(v_half), 1.0), 0.0, 1.0);
        col = mix(v_color, v_color2, t);
    } else if (mode == 5) {
        // Dashed border: fill inside, border ring of params.x px
        // in color2 with dashes along the perimeter. The dash
        // coordinate follows the nearest edge (x along the
        // top/bottom edges, y along the sides), period 12px,
        // 7px on and 5px off; corners are approximate.
        float bw = max(v_params.x, 0.0);
        float ring = clamp(0.5 + (d + bw) / aa, 0.0, 1.0);
        float along = (abs(v_local.x) / max(v_half.x, 1.0) >
                       abs(v_local.y) / max(v_half.y, 1.0))
                          ? v_local.y : v_local.x;
        float dash = step(mod(along, 12.0), 7.0);
        // Same premultiplied border-over-fill composite as
        // mode 1, with ba = ring * dash (phase 28).
        float ba = ring * dash;
        vec4 fill_p = vec4(srgb_decode(v_color.rgb) * v_color.a,
                           v_color.a);
        vec4 bord_p = vec4(srgb_decode(v_color2.rgb) * v_color2.a,
                           v_color2.a);
        premul = bord_p * ba + fill_p * (1.0 - bord_p.a * ba);
        premul_done = true;
    } else if (mode == 6) {
        // Liquid metal: deterministic metallic flow from local
        // coords, no textures. color is the base metal (chrome
        // grey, gold, rose, gunmetal), color2 the highlight tint,
        // params.x a seed/phase so adjacent tiles differ. A
        // diagonal band coordinate is warped by two sine layers
        // (liquid swirl), then shaded dark trough -> base ->
        // specular streak in the tint, with a faint rim light
        // near the SDF edge for a bevelled read. Pattern space is
        // normalized (-1..1), so every tile shows a full flow.
        vec2 uv = v_local / max(v_half, vec2(1.0));
        float ph = v_params.x * 1.6180339;
        float warp = sin(uv.y * 2.1 + ph * 1.7 +
                         sin(uv.x * 1.6 - ph) * 1.3) +
                     0.6 * sin(uv.x * 3.7 - uv.y * 1.9 + ph * 2.3);
        float flow = uv.x * 0.85 + uv.y * 1.35 + warp * 0.55 + ph;
        float lum = 0.5 + 0.5 * sin(flow * 5.0265482);
        float fine = sin(flow * 14.765485 + warp * 2.0);
        float spec = pow(clamp(lum, 0.0, 1.0), 6.0);
        vec3 rgb = mix(v_color.rgb * 0.28, v_color.rgb * 1.15,
                       smoothstep(0.05, 0.75, lum));
        rgb *= 0.96 + 0.07 * fine;
        rgb = mix(rgb, v_color2.rgb, spec * 0.85);
        rgb += v_color2.rgb * pow(spec, 3.0) * 0.35;
        float rim = pow(clamp(1.0 + d / 10.0, 0.0, 1.0), 2.0);
        rgb = mix(rgb, v_color2.rgb, rim * 0.25);
        rgb *= 0.92 + 0.08 * (0.5 - 0.5 * uv.y);
        col = vec4(clamp(rgb, vec3(0.0), vec3(1.0)), v_color.a);
    } else if (mode == 8) {
        // Lit card: true SDF lighting from a point light. The
        // caller expanded the rect by pad = 24 + elevation * 6
        // on every side (shadow/glow room); misc.x is the card
        // radius, so the card half-size is v_half - pad and the
        // centre is unchanged. params.xy is the light position
        // relative to the card centre (frame px), params.z the
        // elevation in px, params.w stays the clip radius.
        // color is the face, color2.rgb the light colour and
        // color2.a the intensity encoded as intensity / 2
        // (intensity 0..2). Intensity 0 degenerates to a plain
        // card exactly: no rim, no shadow, no glow.
        float elev = clamp(v_params.z, 0.0, 64.0);
        float pad = 24.0 + elev * 6.0;
        vec2 half_card = max(v_half - vec2(pad), vec2(0.5));
        float crad = clamp(v_radius, 0.0,
                           min(half_card.x, half_card.y));
        vec2 p = v_local;
        vec2 qc = abs(p) - (half_card - vec2(crad));
        float dc = length(max(qc, vec2(0.0))) +
                   min(max(qc.x, qc.y), 0.0) - crad;
        float cov_card = clamp(0.5 - dc / aa, 0.0, 1.0);
        vec2 light_pos = v_params.xy;
        vec2 to_light = light_pos - p;
        float dist = length(to_light);
        vec2 dir_light = dist > 0.001 ? to_light / dist : vec2(0.0);
        float intensity = clamp(v_color2.a * 2.0, 0.0, 2.0);
        float atten = intensity / (1.0 + (dist / 300.0) * (dist / 300.0));
        vec3 light_rgb = v_color2.rgb;
        // Face: base colour, a gentle gradient toward the
        // light, then a rim band in the last ~3px inside the
        // edge -- highlight where the edge faces the light,
        // darkening where it faces away.
        float plen = length(p);
        vec2 pdir = plen > 0.001 ? p / plen : vec2(0.0);
        float toward = clamp(0.5 + 0.5 * dot(pdir, dir_light),
                             0.0, 1.0);
        // Face illumination falls off with distance to the
        // light (phase 20): a card edge near the lamp picks
        // up a warm wash across its face, not only at the rim.
        vec3 face = v_color.rgb +
                    light_rgb * atten * 0.05 * toward +
                    light_rgb * atten * 0.12 *
                        exp(-dist / 260.0) * toward;
        float rim = smoothstep(-6.0, 0.0, dc);
        vec2 en = p / max(half_card, vec2(1.0));
        float enl = length(en);
        vec2 enorm = enl > 0.001 ? en / enl : vec2(0.0);
        float ndotl = dot(enorm, dir_light);
        face += light_rgb * rim *
                pow(max(ndotl, 0.0), 1.5) * min(atten, 1.0) * 0.75;
        face += light_rgb * exp(dc / 28.0) * max(ndotl, 0.0) * min(atten, 1.0) * 0.18;
        face *= 1.0 - rim * max(-ndotl, 0.0) * 0.30 *
                        min(intensity, 1.0);
        face = clamp(face, vec3(0.0), vec3(1.0));
        // Outside: a directional soft shadow cast away from
        // the light (offset grows with elevation) plus an
        // ambient glow that falls off with distance from the
        // card edge and a core around the light point itself.
        float llen = length(light_pos);
        vec2 ldir = llen > 0.001 ? light_pos / llen : vec2(0.0);
        vec2 soff = -ldir * elev * 1.4 + vec2(0.0, elev * 0.9);
        vec2 ps = p - soff;
        vec2 qs = abs(ps) - (half_card - vec2(crad));
        float sd = length(max(qs, vec2(0.0))) +
                   min(max(qs.x, qs.y), 0.0) - crad;
        float sblur = max(elev * 3.2, 0.001);
        float st = clamp(0.5 - sd / (2.0 * sblur), 0.0, 1.0);
        st = st * st * (3.0 - 2.0 * st);
        float shadow_a = st * 0.20 * clamp(intensity, 0.0, 1.0);
        float glow_a = atten * 0.08 * exp(-max(dc, 0.0) / 48.0) +
                       intensity * 0.30 * exp(-dist / 38.0);
        // Fade outside alpha to zero at the expanded-rect
        // edge so the pad boundary never shows as a hard line.
        vec2 over = abs(p) - half_card;
        float edge_fade = clamp((pad - max(over.x, over.y)) / 48.0, 0.0, 1.0);
        edge_fade = edge_fade * edge_fade * (3.0 - 2.0 * edge_fade);
        float out_a = clamp(shadow_a + glow_a, 0.0, 1.0) * edge_fade;
        float glow_frac = clamp(glow_a / max(out_a, 0.0001),
                                0.0, 1.0);
        vec3 out_rgb = light_rgb * glow_frac;
        // Composite face over outside by card coverage, in
        // premultiplied form so the AA edge does not fringe,
        // then hand the tail a final rgb + alpha with cov 1
        // (clip_cov still applies there).
        float face_a = v_color.a;
        float final_a = mix(out_a, face_a, cov_card);
        vec3 premul = out_rgb * out_a * (1.0 - cov_card) +
                      face * face_a * cov_card;
        vec3 final_rgb = clamp(premul / max(final_a, 0.0001),
                               vec3(0.0), vec3(1.0));
        col = vec4(final_rgb, final_a);
        cov = 1.0;
    } else if (mode == 9) {
        // Cast shadow / lighting occlusion (phase 20): this
        // quad is a caster card expanded by reach px on every
        // side; color is the shadow tint + strength alpha,
        // params.xy the light position relative to the caster
        // centre, params.z the penumbra softness k (larger =
        // sharper), color2.r the reach encoded as reach/512.
        // Visibility is sphere-traced through the caster's
        // analytic rounded-rect SDF along the ray from the
        // pixel to the light (iq soft-shadow estimator):
        // res = min over the march of k * h / t, where h is
        // the SDF clearance and t the distance travelled, so
        // the penumbra widens with distance from the caster
        // (contact-hard at its edge, wide and soft far away)
        // exactly like the reference light model. The caller
        // clips the quad to the receiving card/background, so
        // one emission per caster/receiver pair gives
        // card-to-card occlusion; inside the caster the alpha
        // is masked out so the caster face is never darkened
        // by its own shadow.
        float reach = clamp(v_color2.r * 512.0, 1.0, 512.0);
        vec2 half_card = max(v_half - vec2(reach), vec2(0.5));
        float crad = clamp(v_radius, 0.0,
                           min(half_card.x, half_card.y));
        vec2 p = v_local;
        float dc = sdf_rr(p, half_card, crad);
        vec2 to_light = v_params.xy - p;
        float dist = length(to_light);
        vec2 rd = dist > 0.001 ? to_light / dist : vec2(0.0);
        float k = clamp(v_params.z, 1.0, 64.0);
        float vis = 1.0;
        float t = 1.0;
        for (int i = 0; i < 24; i++) {
            if (t >= dist || vis < 0.002) {
                break;
            }
            float h = sdf_rr(p + rd * t, half_card, crad);
            vis = min(vis, k * h / t);
            t += clamp(h, 2.0, 32.0);
        }
        vis = clamp(vis, 0.0, 1.0);
        float inside_mask = smoothstep(-2.0, 2.0, dc);
        vec2 over = abs(p) - half_card;
        float edge_fade = clamp(
            (reach - max(over.x, over.y)) / (reach * 0.45),
            0.0, 1.0);
        edge_fade = edge_fade * edge_fade *
                    (3.0 - 2.0 * edge_fade);
        float shadow_a = v_color.a * (1.0 - vis) *
                         inside_mask * edge_fade;
        col = vec4(v_color.rgb, clamp(shadow_a, 0.0, 1.0));
        cov = 1.0;
    } else if (mode >= 10 && mode <= 14) {
        // FX fills (phase 20), all shaded from local coords
        // inside the rounded rect (cov above is the edge AA):
        // 10 grain gradient, 11 Bayer dither gradient,
        // 12 mesh gradient, 13 radial glow, 14 fluted glass.
        // color/color2 are the two endpoint colours; params.x
        // / params.y are the per-mode knobs documented at the
        // velo-ui frame_quad_* APIs.
        vec2 half_safe = max(v_half, vec2(1.0));
        vec2 uv = v_local / (half_safe * 2.0) + 0.5;
        if (mode == 10) {
            // Grain gradient: vertical color -> color2 with
            // mono film grain, params.x amount 0..1,
            // params.y seed. Grain cells are device pixels.
            vec3 rgb = mix(v_color.rgb, v_color2.rgb,
                           clamp(uv.y, 0.0, 1.0));
            float grain = fx_hash(floor(v_local + v_half),
                                  v_params.y) - 0.5;
            rgb += grain * clamp(v_params.x, 0.0, 1.0);
            col = vec4(clamp(rgb, vec3(0.0), vec3(1.0)),
                       v_color.a);
        } else if (mode == 11) {
            // Dither gradient: Bayer 4x4 ordered dither
            // between color (top) and color2 (bottom) by the
            // vertical t; params.x is the dither cell size in
            // px, params.y a seed offsetting the matrix.
            float cell_px = clamp(v_params.x, 1.0, 16.0);
            vec2 cell = floor((v_local + v_half) / cell_px) +
                        floor(v_params.y);
            float thr = fx_bayer(cell);
            float pick = step(thr, clamp(uv.y, 0.0, 1.0));
            col = vec4(mix(v_color.rgb, v_color2.rgb, pick),
                       v_color.a);
        } else if (mode == 12) {
            // Mesh gradient: four drifting colour points
            // blended by gaussian weights. The points carry
            // color, color2 and their channel-rotated hues
            // (a two-colour lane cannot name four colours;
            // rotation keeps the palette related). params.x
            // seeds the point layout, params.y is a drift
            // phase the caller can animate.
            float seed = v_params.x;
            float drift = v_params.y;
            float aspect = clamp(half_safe.x / half_safe.y,
                                 0.25, 4.0);
            vec2 asp = vec2(aspect, 1.0);
            vec3 c3 = v_color2.gbr;
            vec3 c4 = v_color.brg;
            vec3 acc = vec3(0.0);
            float wsum = 0.0;
            for (int i = 0; i < 4; i++) {
                float fi = float(i);
                vec2 base = vec2(0.22 + 0.56 * mod(fi, 2.0),
                                 0.22 + 0.56 * floor(fi * 0.5));
                vec2 pos = base + 0.16 * vec2(
                    sin(seed * 3.1 + fi * 2.39 + drift),
                    cos(seed * 2.3 + fi * 1.71 + drift * 0.8));
                vec2 dv = (uv - pos) * asp;
                float wgt = exp(-dot(dv, dv) * 5.0);
                vec3 cc = i == 0 ? v_color.rgb :
                          i == 1 ? v_color2.rgb :
                          i == 2 ? c4 : c3;
                acc += cc * wgt;
                wsum += wgt;
            }
            col = vec4(clamp(acc / max(wsum, 0.0001),
                             vec3(0.0), vec3(1.0)),
                       v_color.a);
        } else if (mode == 13) {
            // Glow: radial light falloff, color2 core at the
            // centre to color at the rim, alpha fading with
            // exp(-k r^2); params.x is k (softness, ~1..10),
            // params.y an intensity multiplier. r is
            // normalized by the smaller half-size, so a
            // square rect with radius = half is a round glow.
            float r = length(v_local) /
                      max(min(v_half.x, v_half.y), 1.0);
            float kk = clamp(v_params.x, 0.1, 16.0);
            float fall = exp(-kk * r * r);
            // Fade to zero at r = 1 so the rect edge never
            // shows as a disc boundary at low softness.
            float edge = clamp((1.0 - r) / 0.25, 0.0, 1.0);
            fall *= edge * edge * (3.0 - 2.0 * edge);
            vec3 rgb = mix(v_color2.rgb, v_color.rgb,
                           smoothstep(0.0, 0.4, r));
            float a = v_color.a * fall *
                      clamp(v_params.y, 0.0, 4.0);
            col = vec4(rgb, clamp(a, 0.0, 1.0));
        } else {
            // Fluted glass (mode 14): vertical ribs over a
            // color -> color2 gradient. params.x is the rib
            // width in px, params.y the rib strength 0..1.
            // Shading approximation of reeded glass: a sine
            // rib profile brightens one flank, darkens the
            // groove, with a specular line per rib. It does
            // not refract the backdrop (that needs the glass
            // composite); over a gradient it reads as fluted.
            vec3 rgb = mix(v_color.rgb, v_color2.rgb,
                           clamp(uv.y, 0.0, 1.0));
            float rib_w = clamp(v_params.x, 2.0, 128.0);
            float strength = clamp(v_params.y, 0.0, 1.0);
            float phase = fract((v_local.x + v_half.x) /
                                rib_w);
            float rib = sin(phase * 6.2831853);
            rgb *= 1.0 + strength * 0.30 * rib;
            rgb += vec3(1.0) * strength * 0.18 *
                   pow(max(rib, 0.0), 8.0);
            rgb *= 1.0 - strength * 0.25 *
                   pow(max(-rib, 0.0), 4.0);
            col = vec4(clamp(rgb, vec3(0.0), vec3(1.0)),
                       v_color.a);
        }
    }
    // Lane colors are sRGB 0..1. Output linear premultiplied into
    // an sRGB attachment so coverage blends in linear space and
    // hardware encodes back -- identical to the D3D12 pipeline.
    if (premul_done) {
        out_color = premul * cov * clip_cov;
        return;
    }
    float a = col.a * cov * clip_cov;
    vec3 lin = srgb_decode(col.rgb);
    out_color = vec4(lin * a, a);
}
