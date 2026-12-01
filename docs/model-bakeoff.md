# Model bake-off (milestone 2)

Clips (real people, Wikimedia Commons; see fixtures/SOURCES.md): poi, walk (handheld, 4 people), flip, mexflip, jog (tiny subject).
Backends: pose_landmarker_heavy (segmentation mask), selfie_multiclass (1-background), deeplab_v3 (class 15). CPU delegate, 480px input.

| Finding | Pose heavy | Selfie multiclass | DeepLab v3 |
|---|---|---|---|
| Picks ONE subject | yes (but may pick the wrong person, e.g. sitting vs jumping) | no — all people | no — all people |
| Edge quality | crisp but blobby, misses thin limbs/hands | best detail | soft, leaks into reflections |
| Small subject (jog, ~50px) | misses | misses full-frame, **finds it in a ROI crop** | misses |
| Time/frame (CPU, 480px) | ~30–130 ms | ~260 ms | ~90 ms |

## Decision
No single model is enough. Pipeline = **subject tracking + ROI refinement**:
1. Full-frame selfie mask → connected components → pick/track ONE subject (largest first, then overlap with previous box).
2. Re-run selfie on a padded crop of the subject (upscaled) → detailed mask; gate by dilated tracked component so neighbours can't leak in.
3. If nothing found full-frame (tiny subject) → tiled scan, then continue ROI-only tracking.
4. Pose (when it fires) is an optional hint used to seed subject choice; it is not required.
Both-direction temporal smoothing happens after pass 1 over stored masks.

## Results of the full pipeline (after fixing the test server — see note)
**Note:** the first bake-off numbers above were produced with a static server without HTTP Range support, so `<video>` could not seek and every
sample was the same frame. Pipeline results below were re-run with `tests/serve.py` (Range-capable). Blob URLs from file uploads are always seekable.

| Clip | Scenario | Result |
|---|---|---|
| poi | single person, indoor, dark, handheld-ish | clean silhouette incl. arms; found 99% of frames |
| walk | handheld, walking toward camera, group of 4 | tracks the touching group as one subject (multi-person = out of scope) |
| flip | static camera, several people, fast jump | tracks the most central/largest person, not necessarily the jumper (out of scope) |
| jog | tiny subject (~5% of frame height), several different runners, pan | mostly lost (4% found). Known limit: subject should fill ≳15% of frame height |
