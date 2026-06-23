# NEOVLE — Lenticular Video & Image Production

Professional browser-based pipeline for producing lenticular video and image content.
Interlace, calibrate and export directly from your browser — no installation required.

---

## Features

- **Multi-view interlacing** — Up to 6 simultaneous video or image views
- **Real-time WebGL2 preview** — Sub-pixel pitch calibration with live feedback
- **Catmull-Rom bicubic shader** — GPU-side 4×4 kernel for maximum quality
- **Export pipeline:**
  - WebCodecs H.264 (MP4) and VP9 (WebM) via `mp4-muxer` / `webm-muxer`
  - FFmpeg WASM H.264, H.265, VP9 CRF
  - PNG Sequence + FFmpeg script (ProRes, DNxHR, FFV1 via local FFmpeg)
- **Display profile management** — Auto-save to localStorage, import/export JSON
- **Sync processor** — FPS snap, duration alignment, resolution harmonisation
- **Browser-compatible error handling** — Toast notifications for codec errors, DRM files, WebGL failures

---

## Tech Stack

- **Next.js 16** (Turbopack, App Router)
- **React 19**
- **WebGL2 / GLSL ES 3.00**
- **WebCodecs API** (Chrome/Edge 94+)
- **FFmpeg WASM** (`@ffmpeg/ffmpeg`, `@ffmpeg/core`)
- **mp4-muxer / webm-muxer**
- **Vitest** — parameterized test suite (127 tests)

---

## Getting Started

```bash
npm install
npm run dev        # dev server at http://localhost:3000
npm run build      # production build
npm run test:run   # run all 127 parameterized tests
npm run test:ui    # Vitest UI
```

---

## Browser Requirements

| Feature | Chrome | Firefox | Safari | Edge |
|---------|--------|---------|--------|------|
| WebGL2 preview | ✅ 56+ | ✅ 51+ | ✅ 15+ | ✅ 79+ |
| WebCodecs H.264 | ✅ 94+ | ❌ | ⚠️ 17.4+ | ✅ 94+ |
| FFmpeg WASM | ✅ | ✅ | ⚠️ | ✅ |
| PNG Sequence | ✅ | ✅ | ✅ | ✅ |

---

## Project Structure

```
src/
  app/              Next.js App Router (layout, page, globals.css)
  components/
    common/         DropZone, PrecisionSlider, ProgressBar, Toast
    sidebar/        ViewsPanel, DisplayProfilePanel, CalibrationPanel,
                    SyncPanel, ExportPanel
    workspace/      VideoPreview (WebGL2), Timeline, ViewThumbnails
  pipeline/         VideoDecoder, SyncProcessor, InterlaceProcessor,
                    FrameValidator, VideoEncoder
  webgl/            LenticularRenderer (WebGL2, GLSL), TestPatternGenerator
  store.tsx         React Context + useReducer state management
  types.ts          Core TypeScript types and defaults
  __tests__/        Vitest parameterized test suites (127 tests)
```

---

## License

Proprietary — NEOVLE © 2026
