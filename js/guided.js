// Guided filter (He et al.): snaps a soft mask to the real image edges. Works inside a window of a w×h Uint8 mask.
function box(src, w, h, r, out) { // mean filter, separable running sums
  const tmp = new Float32Array(w * h);
  for (let y = 0; y < h; y++) { let s = 0; const o = y * w;
    for (let x = -r; x <= r; x++) s += src[o + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) { tmp[o + x] = s / (2 * r + 1); s += src[o + Math.min(w - 1, x + r + 1)] - src[o + Math.max(0, x - r)]; } }
  for (let x = 0; x < w; x++) { let s = 0;
    for (let y = -r; y <= r; y++) s += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) { out[y * w + x] = s / (2 * r + 1); s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x]; } }
}
// mask, guide: Uint8Array of size W*H. win=[x0,y0,x1,y1]. Returns refined mask (new array) — outside the window left as is.
export function guidedRefine(mask, guide, W, H, win, r = 4, eps = 0.0025) {
  const x0 = Math.max(0, win[0] | 0), y0 = Math.max(0, win[1] | 0), x1 = Math.min(W, Math.ceil(win[2])), y1 = Math.min(H, Math.ceil(win[3])), w = x1 - x0, h = y1 - y0;
  const n = w * h, I = new Float32Array(n), P = new Float32Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const q = (y0 + y) * W + x0 + x; I[y * w + x] = guide[q] / 255; P[y * w + x] = mask[q] / 255; }
  const mI = new Float32Array(n), mP = new Float32Array(n), IP = new Float32Array(n), II = new Float32Array(n), mIP = new Float32Array(n), mII = new Float32Array(n);
  for (let i = 0; i < n; i++) { IP[i] = I[i] * P[i]; II[i] = I[i] * I[i]; }
  box(I, w, h, r, mI); box(P, w, h, r, mP); box(IP, w, h, r, mIP); box(II, w, h, r, mII);
  const a = new Float32Array(n), b = new Float32Array(n), ma = new Float32Array(n), mb = new Float32Array(n);
  for (let i = 0; i < n; i++) { const v = mII[i] - mI[i] * mI[i], c = mIP[i] - mI[i] * mP[i]; a[i] = c / (v + eps); b[i] = mP[i] - a[i] * mI[i]; }
  box(a, w, h, r, ma); box(b, w, h, r, mb);
  const out = Uint8Array.from(mask);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, q = Math.min(1, Math.max(0, ma[i] * I[i] + mb[i])); out[(y0 + y) * W + x0 + x] = q * 255; }
  return out;
}
