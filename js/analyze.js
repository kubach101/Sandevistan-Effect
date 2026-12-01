// Pass 1: step through every frame, find + track ONE person, store soft masks on a fixed grid.
import { createSegmenter } from './segment.js';
import { seek, probeFps } from './video.js';
import { toGray, pyramid, estimateShift } from './camera.js';
import { guidedRefine } from './guided.js';
import { components, pickSubject, padBox, dilateComp, boxArea, iou } from './subject.js';

const GRID = 640, ROI = 512;
const scaleBox = (b, k) => b.map((v) => v * k);

export async function analyse(video, { tight = true, stride = 1, kind = 'selfie', delegate = 'GPU', onProgress = () => {}, onFrame = null, signal } = {}) {
  const vw = video.videoWidth, vh = video.videoHeight, k = GRID / Math.max(vw, vh);
  const gw = Math.round(vw * k), gh = Math.round(vh * k);
  const fps = Math.min(30, await probeFps(video));
  const n = Math.max(1, Math.floor(video.duration * fps));
  const seg = await createSegmenter(kind, { delegate });

  const full = new OffscreenCanvas(gw, gh), fx = full.getContext('2d', { willReadFrequently: true });
  const gridC = new OffscreenCanvas(gw, gh), gx = gridC.getContext('2d', { willReadFrequently: true });
  const roiC = new OffscreenCanvas(ROI, ROI), rx = roiC.getContext('2d');
  const tmpC = new OffscreenCanvas(ROI, ROI), tx = tmpC.getContext('2d');
  let ts = 0;

  const sx = vw / gw; // grid → video scale
  // Segment a crop of the video (box in grid coords); returns {data,w,h, crop:[x0,y0,x1,y1] grid coords}
  function segCrop(box) {
    const bw = box[2] - box[0], bh = box[3] - box[1], s = ROI / Math.max(bw, bh);
    const cw = Math.max(8, Math.round(bw * s)), ch = Math.max(8, Math.round(bh * s));
    if (roiC.width !== cw || roiC.height !== ch) { roiC.width = cw; roiC.height = ch; }
    rx.drawImage(video, box[0] * sx, box[1] * sx, bw * sx, bh * sx, 0, 0, cw, ch);
    const m = seg.segment(roiC, (ts += 33)); return m && { ...m, crop: box };
  }

  // Refine inside ROI: keep component tied to prev box, gate neighbours, write into grid-sized uint8 mask.
  function refine(box, prev) {
    const m = segCrop(box); if (!m) return null;
    const { lab, comps } = components(m.data, m.w, m.h, 0.5);
    const sc = (box[2] - box[0]) / m.w;
    const prevR = prev && [(prev[0] - box[0]) / sc, (prev[1] - box[1]) / sc, (prev[2] - box[0]) / sc, (prev[3] - box[1]) / sc];
    const c = pickSubject(comps, m.w, m.h, prevR, 0.01); if (!c) return null;
    const gate = dilateComp(lab, c.id, m.w, m.h, Math.round(0.035 * Math.max(m.w, m.h)));
    // paint gated soft mask into the grid (bilinear upscale via canvas)
    if (tmpC.width !== m.w || tmpC.height !== m.h) { tmpC.width = m.w; tmpC.height = m.h; }
    const id = tx.createImageData(m.w, m.h);
    for (let i = 0; i < gate.length; i++) id.data[i * 4 + 3] = gate[i] ? Math.min(255, m.data[i] * 255 * 1.15) : 0;
    tx.putImageData(id, 0, 0);
    gx.clearRect(0, 0, gw, gh); gx.drawImage(tmpC, box[0], box[1], box[2] - box[0], box[3] - box[1]);
    const px = gx.getImageData(0, 0, gw, gh).data, out = new Uint8Array(gw * gh);
    let x0 = gw, y0 = gh, x1 = 0, y1 = 0, area = 0;
    for (let i = 0, p = 3; i < out.length; i++, p += 4) { const a = px[p]; out[i] = a;
      if (a > 127) { area++; const x = i % gw, y = (i / gw) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
    if (area < gw * gh * 0.0004) return null;
    return { mask: out, box: [x0, y0, x1 + 1, y1 + 1], area };
  }

  function fullScan(prevBox) {
    fx.drawImage(video, 0, 0, gw, gh);
    const m = seg.segment(full, (ts += 33)); if (!m) return null;
    const { comps } = components(m.data, m.w, m.h, 0.5);
    const c = pickSubject(comps, m.w, m.h, prevBox || null); return c && c.box;
  }
  // Tiles upscale tiny subjects so the 256px model can see them. Coarse (3x2) first, then fine (6x4).
  function tileScan() {
    for (const [cols, rows, f] of [[3, 2, 2], [6, 4, 4]]) {
      let best = null; const tw = gw / f * 1.0, th = gh / f * 1.0 * (f === 2 ? 1.33 : 1);
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const b = [c * (gw - tw) / (cols - 1), r * (gh - th) / (rows - 1)]; b.push(b[0] + tw, b[1] + th);
        const m = segCrop(b); if (!m) continue;
        const { comps } = components(m.data, m.w, m.h, 0.5), s = tw / m.w;
        for (const cc of comps) {
          const touches = cc.box[0] <= 1 || cc.box[1] <= 1 || cc.box[2] >= m.w - 1 || cc.box[3] >= m.h - 1;
          if (cc.area > m.w * m.h * 0.0012 && !touches && (!best || cc.area > best.area)) best = { area: cc.area, box: [b[0] + cc.box[0] * s, b[1] + cc.box[1] * s, b[0] + cc.box[2] * s, b[1] + cc.box[3] * s] };
        }
      }
      if (best) return best.box;
    }
    return null;
  }

  const CW = 320, CH = Math.round((gh / gw) * 320 / 2) * 2, camC = new OffscreenCanvas(CW, CH), cx = camC.getContext('2d', { willReadFrequently: true });
  const cam = new Array(n).fill(null); let prevPyr = null, prevBoxForCam = null, refCam = [0, 0], refBox = null, refIdx = 0;
  const masks = new Array(n).fill(null), boxes = new Array(n).fill(null);
  let prev = null, vel = [0, 0], lost = 0, rescan = 0, t0 = performance.now();
  for (let i = 0; i < n; i += stride) {
    if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
    await seek(video, (i + 0.5) / fps);
    let res = null;
    if (prev) {
      const pred = [prev[0] + vel[0], prev[1] + vel[1], prev[2] + vel[0], prev[3] + vel[1]];
      res = refine(padBox(pred, 0.4, 0.3, gw, gh), pred) || refine(padBox(pred, 1.0, 0.7, gw, gh), pred); // fast motion: widen the search
    }
    if (!res) {
      let b = fullScan(prev) || (rescan % 3 === 0 ? tileScan() : null); rescan++;
      if (b) res = refine(padBox(b, 0.25, 0.2, gw, gh), null);
    }
    if (res && tight) { // second, tighter ROI pass: the person fills the model input → finer silhouette
      const r2 = refine(padBox(res.box, 0.1, 0.08, gw, gh), res.box);
      if (r2 && r2.area > res.area * 0.7 && r2.area < res.area * 1.5) res = r2;
    }
    if (res) { // snap edges to the real image (guided filter on the grid-res frame)
      fx.drawImage(video, 0, 0, gw, gh); const g = toGray(fx.getImageData(0, 0, gw, gh), gw, gh);
      res.mask = guidedRefine(res.mask, g, gw, gh, padBox(res.box, 0.06, 0.05, gw, gh), 3, 0.002);
    }
    if (res) {
      if (prev) { const cx = (res.box[0] + res.box[2] - prev[0] - prev[2]) / 2 / stride, cy = (res.box[1] + res.box[3] - prev[1] - prev[3]) / 2 / stride; vel = [vel[0] * 0.5 + cx * stride * 0.5, vel[1] * 0.5 + cy * stride * 0.5]; }
      prev = res.box; lost = 0; rescan = 0; masks[i] = res.mask; boxes[i] = res.box;
    } else if (++lost > 6) { prev = null; vel = [0, 0]; }
    // camera motion (subject excluded). cam[] is cumulative content shift in CW-pixel units.
    cx.drawImage(video, 0, 0, CW, CH); const pyr = pyramid(toGray(cx.getImageData(0, 0, CW, CH), CW, CH), CW, CH, 3);
    // estimate against a reference frame (not the previous one): small real pans accumulate evidence, noise on a static camera stays at exactly 0
    const curBox = res ? res.box : prevBoxForCam;
    if (!prevPyr) { cam[i] = [0, 0]; prevPyr = pyr; refCam = [0, 0]; refBox = curBox; refIdx = i; }
    else {
      const d = estimateShift(prevPyr, pyr, [refBox && scaleBox(refBox, CW / gw), curBox && scaleBox(curBox, CW / gw)].filter(Boolean), CW);
      cam[i] = [refCam[0] + d[0], refCam[1] + d[1]];
      if (Math.hypot(d[0], d[1]) >= 2 || i - refIdx >= 15) { prevPyr = pyr; refCam = cam[i]; refBox = curBox; refIdx = i; }
    }
    prevBoxForCam = curBox;
    if (i % 3 === 0) { onProgress((i + 1) / n, (performance.now() - t0) / 1000); await new Promise((r) => setTimeout(r)); }
  }
  seg.close();
  return finalise({ fps, n, gw, gh, vw, vh, masks, boxes, stride, cam, camScale: gw / CW });
}

// Interpolate stride gaps + fill lost frames, then flicker-suppress over time (both directions).
export function finalise(a, { smooth = 0.5 } = {}) {
  const { n, masks, boxes, gw, gh } = a, N = gw * gh;
  { const c = a.cam, ck = []; for (let i = 0; i < n; i++) if (c[i]) ck.push(i);
    for (let i = 0; i < n; i++) if (!c[i] && ck.length) { let lo = -1, hi = -1; for (const j of ck) { if (j < i) lo = j; else { hi = j; break; } }
      if (lo < 0) c[i] = c[hi]; else if (hi < 0) c[i] = c[lo]; else { const w = (i - lo) / (hi - lo); c[i] = [c[lo][0] * (1 - w) + c[hi][0] * w, c[lo][1] * (1 - w) + c[hi][1] * w]; } } }
  const known = []; for (let i = 0; i < n; i++) if (masks[i]) known.push(i);
  a.found = known.length / n;
  if (!known.length) { a.masks = masks; return a; }
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    if (masks[i]) { out[i] = masks[i]; continue; }
    let lo = -1, hi = -1; for (const j of known) { if (j < i) lo = j; else { hi = j; break; } }
    if (lo >= 0 && hi >= 0 && hi - lo <= Math.max(a.stride * 2, 20)) {
      const w = (i - lo) / (hi - lo), m = new Uint8Array(N), A = masks[lo], B = masks[hi];
      for (let p = 0; p < N; p++) m[p] = A[p] * (1 - w) + B[p] * w; out[i] = m;
      boxes[i] = boxes[lo].map((v, q) => v * (1 - w) + boxes[hi][q] * w);
    } else out[i] = null; // genuinely lost: person not visible
  }
  const sm = new Array(n);
  for (let i = 0; i < n; i++) {
    const c = out[i]; if (!c) { sm[i] = null; continue; }
    const p = out[i - 1] || c, q = out[i + 1] || c, m = new Uint8Array(N);
    for (let x = 0; x < N; x++) {
      const a0 = p[x], b0 = c[x], c0 = q[x], med = a0 > b0 ? (b0 > c0 ? b0 : a0 > c0 ? c0 : a0) : (a0 > c0 ? a0 : b0 > c0 ? c0 : b0);
      m[x] = b0 * (1 - smooth) + med * smooth;
    }
    sm[i] = m;
  }
  a.found = sm.filter(Boolean).length / n; a.masks = sm; a.boxes = boxes; return a;
}
