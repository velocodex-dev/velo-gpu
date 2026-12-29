# gpu

GPU contract, simulation backend and Vulkan/D3D12 backends for
Velocodex, in pure Velo. No C shim, no link-time dependency: native
libraries are loaded at runtime with `@dlopen`.

## Requirements

Velocodex **0.3.0 Alpha or newer**.

## Installation
velocodex add velo-gpu
```toml
# your project's velo.toml
[dependencies]
velo-gpu = "github:velocodex-dev/velo-gpu"
```

## Quick start

```velo
import "pkg:velo-gpu/gpu"

// device-independent core, in-memory backend, zero FFI
var dev = sim_new()
var target = sim_create_texture(dev, TextureDesc(320, 200, FMT_BGRA8_SRGB, 1, 1, TEX_RENDER))
if handle_is_null(target):
    panic("target: " + gpu_err_name(dev.last_error))

sim_begin_encoder(dev)
sim_begin_render(dev, target)
sim_draw(dev, 6)
sim_end_render(dev)
var fence = sim_submit(dev, sim_finish(dev))
sim_complete_fence(dev, fence)
println("fence done: " + str(sim_poll_fence(dev, fence)))
```

```velo
import "pkg:velo-gpu/vulkan"

// real Vulkan device, fail-closed when no driver exists
var d = vk_open()
var px = vk_clear_readback(d, 320, 200, 0.31, 0.36, 1.0)
println("center pixel: " + str(px))
```

## Modules

| import | contents |
|---|---|
| `pkg:velo-gpu/gpu` | descriptor validation, generational handles, lease tracker, frame ring, LRU cache, `SimGpu` backend |
| `pkg:velo-gpu/vulkan` | Vulkan device open, offscreen clear pass, fence + readback |
| `pkg:velo-gpu/vulkan_quad` | instanced quad pipeline presenting one flat instance lane in a single draw |
| `pkg:velo-gpu/vulkan_glyph` | quad lane + glyph lane in one render pass, glyph draw sampling an R8 alpha atlas |
| `pkg:velo-gpu/vulkan_swapchain` | `VK_KHR_xlib_surface` / `VK_KHR_wayland_surface` swapchain present of the quad lane, with optional glyph-atlas text |
| `pkg:velo-gpu/d3d12` | D3D12 device, command list, DXGI swapchain clear + instanced quad/glyph/image lane present + window input (Windows) |

## pkg:velo-gpu/gpu

The device-independent core. Zero FFI, runs on every target including
wasm, so applications and tests work headless before any real device
exists.

- **Validation**: `gpu_validate_buffer`, `gpu_validate_texture` check
  usage bitmasks, alignment and mip/sample rules fail-closed, before
  any device is touched. `gpu_align_up`, `gpu_is_aligned`,
  `gpu_row_pitch`, `gpu_copy_pitch`, `fmt_bytes_per_pixel` carry the
  layout arithmetic; `gpu_err_name` names every error value.
- **Handles**: `Handle` is generational. `handle_null`,
  `handle_is_null`; a stale or double release is an error value, never
  a silent alias of a recycled slot.
- **Leases**: `lease_new`, `lease_acquire`, `lease_release`,
  `lease_valid` track who holds a resource across frames.
- **Frame ring**: `ring_new`, `ring_acquire`, `ring_submit` lock each
  ring slot to its fence, so a slot is never reused early.
- **Cache**: `cache_new`, `cache_get`, `cache_put` — an LRU cache with
  an explicit byte budget and explicit eviction.
- **SimGpu**: the whole contract in memory. `sim_new`,
  `sim_create_buffer`, `sim_create_texture`, `sim_destroy`, the
  encoder state machine (`sim_begin_encoder`, `sim_begin_render`,
  `sim_draw`, `sim_end_render`, `sim_finish`, `sim_submit`), exact
  fences (`sim_poll_fence`, `sim_complete_fence`), plus fault
  injection (`sim_fail_next`) and device loss (`sim_lose_device`) for
  testing failure paths.

## pkg:velo-gpu/vulkan

A real Vulkan backend over `@dlopen("libvulkan.so.1")` + `@dlsym` +
`@call_ptr`. No Vulkan headers, no C shim, no link-time dependency;
struct layouts are written by hand.

- `vk_open()` creates instance, physical device, graphics queue and
  logical device. Fail-closed: with no ICD installed it returns a
  clean `NoDevice`, never a crash.
- `vk_clear_readback(d, w, h, r, g, b)` renders an offscreen clear
  pass and reads the center pixel back through fence + copy + map.
- `vk_close(d)` releases the device.

Proven headless on Mesa Lavapipe (llvmpipe, Vulkan 1.4): center pixel
exact, 60 clear+readback 720p frames in ~0.34 s in a shared VM.

## pkg:velo-gpu/vulkan_quad

One flat instance lane presented in a single instanced draw — the
present path a UI frame takes. Embedded SPIR-V (generated from
`shaders/quad.vert` / `shaders/quad.frag` by `shaders/gen_spirv.velo`),
rounded-rect SDF coverage in the fragment shader. Lane colors
are sRGB; the shader outputs linear premultiplied into an sRGB
attachment (the same pipeline as D3D12), so coverage blends in
linear space instead of washing edges out in gamma space,
viewport as push constants, offscreen readback.

- `vk_draw_quads(...)` draws the whole lane and reads pixels back.

Proven headless on Lavapipe: tile and background pixels within
1 LSB of the sRGB input, 10,000
instances at 720p draw+readback in ~50 ms in a shared VM.

## pkg:velo-gpu/vulkan_glyph

Text on the native present path: one render pass draws the quad
lane, then one instanced glyph draw sampling an R8 alpha atlas
(the `velo-ui` glyph atlas shape) through a combined image
sampler. The atlas uploads through a staging buffer with explicit
layout barriers (`UNDEFINED -> TRANSFER_DST -> SHADER_READ_ONLY`),
linear clamp-to-edge sampling, embedded SPIR-V (generated from
`shaders/glyph.vert` / `shaders/glyph.frag` by
`shaders/gen_spirv.velo`), offscreen readback. Either lane may be
empty; invalid descriptors fail closed before any device work.

- `vk_draw_quads_glyphs(...)` draws both lanes and reads pixels
  back. Quad instance: 10 floats. Glyph instance: 12 floats
  (rect, UV rect, color).

Proven headless on Lavapipe: shaped text (53 glyph instances from
a 1024x1024 atlas) over the quad lane, tile and background pixels
within 1 LSB, dark text ink 816 px and white button ink 118 px by
readback, ~39 ms including atlas upload in a shared VM.

## pkg:velo-gpu/vulkan_swapchain

Real present: a swapchain for an X11 window
(`VK_KHR_xlib_surface`) or a Wayland surface
(`VK_KHR_wayland_surface`), the same flat quad lane drawn once
per frame, optionally followed by one instanced glyph draw
sampling an R8 alpha atlas in the same render pass — acquire,
draw, FIFO present, exact fence. No offscreen readback, no blit.

- `vk_swapchain_open(display, window, w, h)` and
  `vk_swapchain_open_wayland(display, surface, w, h)` open device,
  surface and swapchain (present-capable queue, BGRA8/RGBA8 SRGB preferred,
  mutable-format SRGB view over the UNORM twin otherwise).
- `vk_swapchain_present(sc, r, g, b, instances, count)` presents one
  quad-only frame; `VK_ERROR_OUT_OF_DATE_KHR` recreates once and
  retries.
- `vk_swapchain_present_glyphs(sc, r, g, b, quads, quad_count,
  glyphs, glyph_count, atlas_alpha, atlas_w, atlas_h,
  atlas_version)` presents quad + glyph lanes. The atlas texture
  is cached by `(atlas_w, atlas_h, atlas_version)` and re-uploaded
  only when the size or version changes, so the caller bumps
  `atlas_version` whenever the alpha bytes change (new glyphs or
  an atlas reset). `sc.atlas_uploads` counts uploads. Either lane
  may be empty; a glyph lane without a valid atlas fails closed.
- `vk_swapchain_resize(sc, w, h)`, `vk_swapchain_close(sc)`.
- Fail-closed: no display, no ICD or no present queue is a clean
  `NoDevice`, never a crash.

Proven under Xvfb on Lavapipe: 720x420, 4 swapchain images, 90
frames presented with a mid-stream recreate, shaped text in the
present (56 glyph instances, one atlas upload for the whole run),
tile pixel and dark/white text ink read back from the window
itself. Proven on Weston headless + Lavapipe for Wayland: 5
swapchain images, frames presented with the same glyph lane, and
a compositor screenshot with tile, background and text-ink pixels
exact.

## pkg:velo-gpu/d3d12

Windows D3D12 backend: descriptor layouts (resource, queue, RTV
heap) validated fail-closed (`d3d12_resource_desc`,
`d3d12_queue_desc`, `d3d12_rtv_heap_desc`, `d3d12_dxgi_format`),
`d3d12_open()` via `@dlopen("d3d12.dll")` + `D3D12CreateDevice`,
and a present path: `d3d12_swapchain_open(width, height, title)`
opens a Win32 window, a direct command queue, a flip-discard DXGI
swapchain with two buffers, an RTV descriptor heap, a command
allocator and graphics command list, and a fence with a Win32
event. `d3d12_present_clear(sc, r, g, b)` records the
PRESENT/RENDER_TARGET barriers, clears the back buffer, executes,
presents with vsync, and waits the fence before returning, so the
next frame never records over in-flight work. Window messages are
pumped every frame and during the fence wait, and all 32-bit
Win32/COM return values are masked before use. The adapter name, the last HRESULT, and the name of the stage
that produced it (`last_stage`, e.g. `CreateCommandQueue` or
`Present`) are reported on the swapchain value for diagnostics. Off Windows it is a clean `NoDevice`.

`d3d12_present_quads(sc, r, g, b, instances, count)` presents the
same flat 10-float instance lane as the Vulkan quad pipeline
(rect, color, radius, pad) in a single instanced draw over the
cleared back buffer: an upload-heap vertex buffer grown on
demand, a root signature with two 32-bit viewport constants, and
a graphics PSO whose HLSL is compiled at runtime through
`d3dcompiler_47.dll`, with the same rounded-rect SDF coverage
and alpha blending as Vulkan. See `examples/d3d12-quads` for the
velo-ui counter scene presented this way.

`d3d12_present_quads_glyphs(sc, r, g, b, quads, quad_count,
glyphs, glyph_count, atlas_alpha, atlas_w, atlas_h,
atlas_version)` adds the glyph lane: 12-float instances (rect, UV,
color) sampling an alpha atlas texture uploaded whenever
`atlas_version` changes, drawn instanced over the quads with a
static linear-clamp sampler.
`d3d12_present_quads_glyphs_image(..., images, image_count,
image_pixels, image_w, image_h, image_version)` adds an RGBA8
sRGB image lane in the same 12-float instance shape (rect, UV,
tint), sampled through a second SRV in the same heap; the
showcase draws the official Velocodex atom logo this way. Window input is recorded while
messages pump: `d3d12_poll_input(sc)` fills `input_mouse_x/y`,
`input_clicked` + click position, `input_keys` (typed text),
`input_backspace`, and `input_closed`; `d3d12_input_clear(sc)`
resets the per-frame fields. See `examples/d3d12-ui-showcase` for
real labels, a clickable counter, toggles, nav, and a typing
field.

## Scope

- The core (`gpu`) is complete and target-independent; backends land
  behind the same contract without changing it.
- Vulkan present covers offscreen readback and X11/Wayland
  swapchain, both with quad and glyph-atlas text lanes; Windows
  swapchain present is not yet done.
- D3D12 clear, quad lane, glyph-atlas text lane, RGBA image lane,
  and window click/keyboard input are proven on real Windows
  hardware (RTX 3050; 900-frame UI showcase).
- Text shaping is a host job, not a GPU job; see `velo-ui`.

## Testing

Tests are plain Velo programs in `tests/`, run from the package
directory:

```sh
velocodex run tests/test_gpu.velo
```

Regenerate the embedded SPIR-V modules after editing a shader with
the pure-Velo generator (requires `glslangValidator` on `PATH`, or
set `GLSLANG` to its path):

```sh
velocodex run shaders/gen_spirv.velo
velocodex run shaders/gen_spirv.velo -- --check
```

## License

Dual MIT OR Apache-2.0: see [LICENSE-MIT](LICENSE-MIT) and
[LICENSE-APACHE](LICENSE-APACHE).
