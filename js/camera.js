// Global camera translation between frames: coarse-to-fine SAD block matching, subject region excluded.
// A pyramid is built from a 320px-wide gray image. shift d means: content at p in prev appears at p+d in cur.
export function toGray(imgData, w, h) { const g = new Uint8Array(w * h), d = imgData.data; for (let i = 0, p = 0; i < g.length; i++, p += 4) g[i] = (d[p] * 77 + d[p + 1] * 150 + d[p + 2] * 29) >> 8; return g; }
function down(g, w, h) { const w2 = w >> 1, h2 = h >> 1, o = new Uint8Array(w2 * h2); for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) { const p = 2 * y * w + 2 * x; o[y * w2 + x] = (g[p] + g[p + 1] + g[p + w] + g[p + w + 1]) >> 2; } return o; }
export function pyramid(g, w, h, levels = 3) { const L = [{ g, w, h }]; for (let i = 1; i < levels; i++) { const p = L[i - 1]; L.push({ g: down(p.g, p.w, p.h), w: p.w >> 1, h: p.h >> 1 }); } return L; } // L[0] finest

function sad(A, B, dx, dy, excl, step) {
  const { g: a, w, h } = A, b = B.g; let s = 0, n = 0;
  const x0 = Math.max(0, dx), x1 = Math.min(w, w + dx), y0 = Math.max(0, dy), y1 = Math.min(h, h + dy);
  for (let y = y0; y < y1; y += step) for (let x = x0; x < x1; x += step) {
    if (excl && excl[y * w + x]) continue;
    const pi = (y - dy) * w + (x - dx); const d = b[y * w + x] - a[pi]; s += d < 0 ? -d : d; n++;
  }
  return n > w * h / (step * step) * 0.08 ? s / n : 1e9;
}
function exclMask(boxes, w, h, sc) { const m = new Uint8Array(w * h); for (const b of boxes) { if (!b) continue; const x0 = Math.max(0, (b[0] * sc - 2) | 0), y0 = Math.max(0, (b[1] * sc - 2) | 0), x1 = Math.min(w, Math.ceil(b[2] * sc + 2)), y1 = Math.min(h, Math.ceil(b[3] * sc + 2)); for (let y = y0; y < y1; y++) m.fill(1, y * w + x0, y * w + x1); } return m; }

// boxes: subject boxes in "grid" coords; gridW = grid width used for those boxes. Returns [dx,dy] in finest-level pixels.
export function estimateShift(prevPyr, curPyr, boxes, gridW) {
  const L = prevPyr.length; let dx = 0, dy = 0;
  for (let l = L - 1; l >= 0; l--) {
    const P = prevPyr[l], C = curPyr[l], ex = exclMask(boxes, P.w, P.h, P.w / gridW);
    if (l < L - 1) { dx *= 2; dy *= 2; }
    const R = l === L - 1 ? Math.max(6, P.w >> 3) : 2, step = 1;
    let best = 1e18, bx = dx, by = dy;
    for (let y = dy - R; y <= dy + R; y++) for (let x = dx - R; x <= dx + R; x++) { const s = sad(P, C, x, y, ex, step) + 0.002 * (Math.abs(x) + Math.abs(y)); if (s < best) { best = s; bx = x; by = y; } }
    if (best >= 1e9) return [0, 0];
    dx = bx; dy = by;
    if (l === 0) { // sub-pixel: parabola through the SAD minimum on each axis
      const c = best - 0.002 * (Math.abs(bx) + Math.abs(by)), f = (a, m, b2) => { const d = a - 2 * m + b2; return d > 1e-6 ? Math.max(-0.5, Math.min(0.5, (a - b2) / (2 * d))) : 0; };
      const sx = [sad(P, C, bx - 1, by, ex, 1), c, sad(P, C, bx + 1, by, ex, 1)], sy = [sad(P, C, bx, by - 1, ex, 1), c, sad(P, C, bx, by + 1, ex, 1)];
      if (sx[0] < 1e9 && sx[2] < 1e9) dx += f(...sx); if (sy[0] < 1e9 && sy[2] < 1e9) dy += f(...sy);
    }
  }
  // significance gate: a textureless scene (or noise) must not invent camera motion
  const P0 = prevPyr[0], C0 = curPyr[0], ex0 = exclMask(boxes, P0.w, P0.h, P0.w / gridW);
  const s0 = sad(P0, C0, 0, 0, ex0, 1), s1 = sad(P0, C0, Math.round(dx), Math.round(dy), ex0, 1);
  if (!(s0 - s1 > 0.5 && s1 < s0 * 0.85)) return [0, 0];
  return [dx, dy];
}
