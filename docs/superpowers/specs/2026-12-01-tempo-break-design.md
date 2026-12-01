# TEMPO//BREAK — design (approved by user 2026-12-01)

Browser-only tool: upload a single-person clip, get the "Sandevistan" look from Cyberpunk: Edgerunners
(world slows/greens, the user keeps natural colour and leaves a trail of posterised cyan→blue→purple copies).

## Goals
- Accuracy first: clean person masks, stable across camera moves.
- Few, clear settings: trail length, spacing, world slowdown, green intensity, palette, particles, precision.
- Cyberpunk-styled site (own brand TEMPO//BREAK; no show/game logos, art or names in the UI).
- Downloadable result (WebM via WebCodecs; original audio not required at v1 → noted limitation).

## Non-goals
Multi-person scenes, server processing, show/game assets.

## Approaches considered
1. Realtime canvas + MediaRecorder: drops frames, no future-frame smoothing. Rejected.
2. **Two-pass offline (chosen):** pass 1 decode all frames → masks + camera motion; temporal smoothing both
   directions; pass 2 render + WebCodecs encode.
3. Server-side ffmpeg/python: violates browser-only.

## Pipeline (my calls)
- Segmentation: MediaPipe tasks-vision, self-hosted in `vendor/` (no CDN at runtime). Model chosen by bake-off
  (pose_landmarker segmentation vs selfie_multiclass vs deeplab) on real clips — see `docs/model-bakeoff.md`.
- Camera compensation: translation via phase correlation on low-res luma, person masked out.
- Trails: copies of the person's real pixels from frame t−k·spacing, shifted by accumulated camera motion,
  posterised + tinted along gradient, oldest first, live person on top in natural colour.
- World slow: clean-plate (last-seen background where mask==0, camera-aligned) held/time-stretched; subtle default.
- Grade: green monochrome-ish grade of everything except the live person; particles.

## Milestones (each committed separately)
1 scaffold+style+upload/playback · 2 segmentation bake-off · 3 two-pass analysis + temporal smoothing ·
4 trails · 5 world grade + slow + particles · 6 camera compensation · 7 export · 8 tests + tuning
