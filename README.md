# velo-gpu

GPU programming for Velocodex, in pure Velo. Build and test against
an in-memory device anywhere, then present with Vulkan on Linux,
D3D12 on Windows, or WebGPU in the browser. No C shim and no
external toolchain.

![velo-gpu D3D12 showcase](assets/showcase.gif)

## Installation

```sh
velocodex add velo-gpu
```

or in your project's `velo.toml`:

```toml
[dependencies]
velo-gpu = "github:velocodex-dev/velo-gpu"
```

Requires Velocodex 0.4.0 or newer.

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
| `pkg:velo-gpu/webgpu` | WebGPU 3D in the browser (wasm32) |

## pkg:velo-gpu/gpu

The device-independent core. It runs on every target, including
wasm, so GPU logic is testable with no hardware and no window.

- **Buffers and textures**: `gpu_validate_buffer` and
  `gpu_validate_texture` check a description before any device sees
  it; `gpu_align_up`, `gpu_row_pitch` and `gpu_copy_pitch` carry the
  layout arithmetic.
- **Handles**: a handle is one packed `Int` (slot, generation and
  epoch in a single value, so creating one never allocates).
  `handle_is_null` tests it; `handle_slot`, `handle_gen` and
  `handle_epoch` read the parts back. Releasing the same handle
  twice, or using one after release, is an error value you can
  check, never a silent alias.
- **Leases, frame ring, cache**: `lease_new`, `ring_new` and
  `cache_new` track resources across frames, lock each frame slot
  to its fence, and cache by an explicit byte budget.
- **In-memory device**: `sim_new` gives the whole contract in
  memory: `sim_create_buffer`, `sim_create_texture`, `sim_destroy`,
  the encoder (`sim_begin_encoder`, `sim_begin_render`, `sim_draw`,
  `sim_end_render`, `sim_finish`, `sim_submit`) and exact fences
  (`sim_poll_fence`, `sim_complete_fence`). `sim_fail_next` and
  `sim_lose_device` exercise failure paths in tests.
- **Errors**: `gpu_err_name` names every error value.

## Backends

- **Vulkan** (`pkg:velo-gpu/vulkan`): `vk_open()` opens a device and
  fails cleanly with no driver; `vk_clear_readback(d, w, h, r, g, b)`
  renders offscreen and reads a pixel back; `vk_close(d)` releases
  the device. `vulkan_quad` and `vulkan_glyph` draw a whole frame of
  rounded rectangles, with or without text, in one instanced draw.
  `vulkan_swapchain` presents window frames on X11 and Wayland,
  including glyph and image lanes and true backdrop-blur glass.
- **D3D12** (`pkg:velo-gpu/d3d12`): window, present and input on
  Windows. `d3d12_swapchain_open(width, height, title)` opens a
  window ready to present; the `d3d12_present_quads*` family
  presents quad, glyph, image and triangle lanes in segment order;
  `d3d12_poll_input(sc)` reports mouse, clicks, typed text and
  window close. Off Windows every open fails cleanly.
- **WebGPU** (`pkg:velo-gpu/webgpu`): 3D in the browser from pure
  Velo on `wasm32`. Meshes are generated in Velo (`mesh_cube`,
  `mesh_sphere`, `mesh_torus`, `mesh_cone`, `mesh_plane`, or your
  own with `mesh_new`), matrices are column-major `Mat4`
  (`mat_trs`, `mat_perspective`, `mat_look_at`, `mat_mul`), and
  `webgpu_frame` / `webgpu_draw_trs` / `webgpu_present` drive the
  frame. Off `wasm32` the mesh and matrix half stays testable and
  `webgpu_open` fails cleanly.

## Scope

- Pure Velo throughout: no C shim, no extra toolchain.
- The core is target-independent; Vulkan covers Linux, D3D12
  covers Windows and WebGPU covers the browser (wasm32) behind
  the same contract.
- Text shaping belongs to `velo-ui`; this package presents the
  glyphs it produces.
- There is no Metal backend, so macOS is not a target yet.

## Testing

Tests are plain Velo programs in `tests/`, run from the package
directory:

```sh
velocodex run tests/test_gpu.velo
velocodex run tests/test_quad_modes.velo
velocodex run tests/test_webgpu.velo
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
