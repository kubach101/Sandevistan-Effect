// Subject selection on soft masks: threshold → connected components → track one person.
export function components(data, w, h, thr = 0.5) {
  const lab = new Int32Array(w * h), comps = [], stack = new Int32Array(w * h);
  for (let s = 0; s < w * h; s++) {
    if (lab[s] || data[s] < thr) continue;
    const id = comps.length + 1; let sp = 0, area = 0, x0 = w, y0 = h, x1 = 0, y1 = 0;
    stack[sp++] = s; lab[s] = id;
    while (sp) {
      const p = stack[--sp], x = p % w, y = (p / w) | 0; area++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x > 0 && !lab[p - 1] && data[p - 1] >= thr) { lab[p - 1] = id; stack[sp++] = p - 1; }
      if (x < w - 1 && !lab[p + 1] && data[p + 1] >= thr) { lab[p + 1] = id; stack[sp++] = p + 1; }
      if (y > 0 && !lab[p - w] && data[p - w] >= thr) { lab[p - w] = id; stack[sp++] = p - w; }
      if (y < h - 1 && !lab[p + w] && data[p + w] >= thr) { lab[p + w] = id; stack[sp++] = p + w; }
    }
    comps.push({ id, area, box: [x0, y0, x1 + 1, y1 + 1] });
  }
  return { lab, comps };
}

export const boxArea = (b) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
export function iou(a, b) {
  const i = boxArea([Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]);
  return i / (boxArea(a) + boxArea(b) - i || 1);
}
export function padBox(b, fx, fy, W, H) {
  const w = b[2] - b[0], h = b[3] - b[1], px = w * fx, py = h * fy;
  return [Math.max(0, b[0] - px), Math.max(0, b[1] - py), Math.min(W, b[2] + px), Math.min(H, b[3] + py)];
}

// Pick the subject component. prev: predicted box (same coordinate space) or null.
export function pickSubject(comps, W, H, prev, minFrac = 0.0015) {
  let best = null, bs = 0;
  for (const c of comps) {
    if (c.area < W * H * minFrac * (prev ? 0.3 : 1)) continue;
    let s;
    if (prev) { s = iou(c.box, prev) * 4 + c.area / (W * H) + overlapFrac(c.box, prev); }
    else { const cx = (c.box[0] + c.box[2]) / 2 / W, cy = (c.box[1] + c.box[3]) / 2 / H; s = c.area / (W * H) * (1.2 - Math.hypot(cx - 0.5, cy - 0.5)); }
    if (s > bs) { bs = s; best = c; }
  }
  return best;
}
const overlapFrac = (a, b) => boxArea([Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]) / (boxArea(a) || 1);

// Binary dilation of comp label → Uint8 gate (box-blur style, r px)
export function dilateComp(lab, id, w, h, r) {
  const m = new Uint8Array(w * h); for (let i = 0; i < m.length; i++) m[i] = lab[i] === id ? 1 : 0;
  const t = new Uint8Array(w * h), o = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) { let last = -1e9; for (let x = 0; x < w; x++) { if (m[y * w + x]) last = x; } // forward/back sweep
    let l = -1e9; for (let x = 0; x < w; x++) { if (m[y * w + x]) l = x; t[y * w + x] = x - l <= r ? 1 : 0; }
    l = 1e9; for (let x = w - 1; x >= 0; x--) { if (m[y * w + x]) l = x; if (l - x <= r) t[y * w + x] = 1; } }
  for (let x = 0; x < w; x++) { let l = -1e9; for (let y = 0; y < h; y++) { if (t[y * w + x]) l = y; o[y * w + x] = y - l <= r ? 1 : 0; }
    l = 1e9; for (let y = h - 1; y >= 0; y--) { if (t[y * w + x]) l = y; if (l - y <= r) o[y * w + x] = 1; } }
  return o;
}
