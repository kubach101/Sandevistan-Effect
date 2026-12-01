# TEMPO//BREAK

Browser-only "time dilation" video effect inspired by the Sandevistan scenes in Cyberpunk: Edgerunners. Fan-made, unaffiliated; no show/game assets.
Upload a clip with one person → the world slows and turns neon green, the person keeps natural colour and leaves a cyan→violet trail of posterised afterimages.

## Run
Live (GitHub Pages): https://kubach101.github.io/Sandevistan-Effect/

`python3 tests/serve.py 8123` (a Range-capable static server) then open http://localhost:8123/ — any static host with Range support works. Chrome/Edge recommended (WebCodecs export).
Everything is self-hosted in `vendor/` and `models/`; nothing is uploaded.

## How it works
1. **Analyse** (`js/analyze.js`): seeks every frame, tracks one subject (MediaPipe selfie-multiclass on the full frame, then on an upscaled ROI crop; tile scan for small subjects), stores soft masks, estimates global camera shift (`js/camera.js`), smooths masks over time both directions.
2. **Render** (`js/render.js`): lagging "world" video patched around the lagged silhouette + green gradient map; trail = past cut-outs, posterised, tinted, shifted by camera motion; live person on top; particles.
3. **Export** (`js/export.js`): frame-by-frame WebCodecs VP9/VP8 → WebM (no audio).

## Known limits
- One person. Groups are tracked as one blob; with several people it may follow the wrong one.
- Subject should fill ≳15% of frame height (tiny subjects are mostly lost — see docs/model-bakeoff.md).
- No audio in the export. Output is capped at 960px on the long side.
- Camera model is translation only (no zoom/rotation). Preview/export speed depends on the machine; headless software rendering ≈ 0.2 s/frame.
- Not yet verified on a real GPU browser session or with MP4/H.264 uploads from phones (tested with VP9 WebM only).

## Tests (need `~/.venvs/tools` with playwright; fixtures are not committed, see fixtures/SOURCES.md)
`tests/e2e.py <clip> fast|accurate` (upload → analyse → seek → export), `tests/analyze.py`, `tests/render.py`, `tests/bakeoff.py`.
