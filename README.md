# gpu

GPU programming for Velocodex, in pure Velo. Build and test against
an in-memory device anywhere, then present with Vulkan on Linux or
D3D12 on Windows.

![velo-gpu D3D12 showcase](assets/showcase.gif)

*Presenting the velo-ui showcase through the D3D12 backend: quads,
text and the logo in one instanced draw per lane.
[Poster](assets/showcase.png) · [MP4](assets/showcase.mp4)*

## Requirements

Velocodex **0.3.0 Alpha or newer**.

## Installation

```sh
velocodex add velo-gpu
```

or in your project's `velo.toml`:

```toml
[dependencies]
velo-gpu = "github:velocodex-dev/velo-gpu"
```

## Quick start

```velo
import "pkg:velo-gpu/gpu"

var dev = sim_new()
var buf = sim_create_buffer(dev, 4096, BUF_VERTEX | BUF_COPY_DST, MEM_DEVICE)
println(f"buffer ok: {not handle_is_null(buf)}")
println(f"row pitch: {gpu_row_pitch(1280, FMT_RGBA8_UNORM)}")
sim_destroy(dev, buf)
```

The same contract drives the real backends: open a device, draw a
frame, present it. A missing driver or display is a clean error
value, never a crash.

## Modules

| import | contents |
|---|---|
| `pkg:velo-gpu/gpu` | buffers, textures, handles, fences, in-memory device |
| `pkg:velo-gpu/vulkan` | Vulkan device and offscreen rendering on Linux |
| `pkg:velo-gpu/vulkan_quad` | instanced quad drawing with Vulkan |
| `pkg:velo-gpu/vulkan_glyph` | quads and text in one Vulkan pass |
| `pkg:velo-gpu/vulkan_swapchain` | Vulkan window present for X11 and Wayland |
| `pkg:velo-gpu/d3d12` | D3D12 window, present and input on Windows |

## pkg:velo-gpu/gpu

The device-independent core. It runs on every target, including
wasm, so GPU logic is testable with no hardware and no window.

- **Buffers and textures**: `gpu_validate_buffer` and
  `gpu_validate_texture` check a description before any device sees
  it; `gpu_align_up`, `gpu_row_pitch` and `gpu_copy_pitch` carry the
  layout arithmetic.
- **Handles**: `handle_is_null` tests a resource handle. Releasing
  the same handle twice, or using one after release, is an error
  value you can check, never a silent alias.
- **Leases, frame ring, cache**: `lease_new`, `ring_new` and
  `cache_new` track resources across frames, lock each frame slot
  to its fence, and cache by an explicit byte budget.
- **In-memory device**: `sim_new` gives the whole contract in
  memory — `sim_create_buffer`, `sim_create_texture`, `sim_destroy`,
  the encoder (`sim_begin_encoder`, `sim_begin_render`, `sim_draw`,
  `sim_end_render`, `sim_finish`, `sim_submit`) and exact fences
  (`sim_poll_fence`, `sim_complete_fence`). `sim_fail_next` and
  `sim_lose_device` exercise failure paths in tests.
- **Errors**: `gpu_err_name` names every error value.

## pkg:velo-gpu/vulkan

- `vk_open()` opens a Vulkan device; with no driver it fails
  cleanly instead of crashing.
- `vk_clear_readback(d, w, h, r, g, b)` renders offscreen and reads
  a pixel back, handy for tests and screenshots.
- `vk_close(d)` releases the device.

## pkg:velo-gpu/vulkan_quad

- `vk_draw_quads(...)` draws a whole frame of rounded rectangles in
  one instanced draw and reads pixels back. This is the present
  path a `velo-ui` frame takes.

## pkg:velo-gpu/vulkan_glyph

- `vk_draw_quads_glyphs(...)` draws quads and text together,
  sampling a glyph atlas from `velo-ui`. Either lane may be empty.

## pkg:velo-gpu/vulkan_swapchain

Window present on Linux, for X11 and Wayland.

- `vk_swapchain_open(display, window, w, h)` and
  `vk_swapchain_open_wayland(display, surface, w, h)` open the
  window surface.
- `vk_swapchain_present(sc, r, g, b, instances, count)` presents one
  frame of quads; `vk_swapchain_present_glyphs(...)` adds text.
  Bump `atlas_version` when the glyph atlas changes and it
  re-uploads itself.
- `vk_swapchain_resize(sc, w, h)` and `vk_swapchain_close(sc)`.
- No display or no present queue is a clean error, never a crash.

## pkg:velo-gpu/d3d12

Window, present and input on Windows.

- `d3d12_swapchain_open(width, height, title)` opens a window ready
  to present; `d3d12_present_clear(sc, r, g, b)` clears a frame.
- `d3d12_present_quads(sc, r, g, b, instances, count)` presents a
  frame of quads in one instanced draw.
  `d3d12_present_quads_glyphs(...)` adds text, and
  `d3d12_present_quads_glyphs_image(...)` adds images such as a
  logo.
- `d3d12_poll_input(sc)` reports mouse position, clicks, typed text,
  backspace and window close; `d3d12_input_clear(sc)` resets the
  per-frame fields.
- Off Windows every open fails cleanly instead of crashing.

## Scope

- Pure Velo throughout: no C shim, no extra toolchain.
- The core is target-independent; Vulkan covers Linux and D3D12
  covers Windows behind the same contract.
- Text shaping belongs to `velo-ui`; this package presents the
  glyphs it produces.

## Testing

Tests are plain Velo programs in `tests/`, run from the package
directory:

```sh
velocodex run tests/test_gpu.velo
```

After editing a shader in `shaders/`, regenerate the embedded
modules with the pure-Velo generator:

```sh
velocodex run shaders/gen_spirv.velo
velocodex run shaders/gen_spirv.velo -- --check
```

## License

Dual MIT OR Apache-2.0: see [LICENSE-MIT](LICENSE-MIT) and
[LICENSE-APACHE](LICENSE-APACHE).
