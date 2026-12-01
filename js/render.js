// Pass 2: compose a frame — slowed/graded world, tinted trail of past silhouettes, live person in natural colour.
const PALETTES = {
  cyan: ['#4dfff0', '#1fb8ff', '#3b6bff', '#7a35ff', '#a02cff'],
  magenta: ['#ff6ae6', '#ff2fa8', '#ff1f5a', '#c00a3c', '#7a0030'],
  gold: ['#fff27a', '#ffc933', '#ff9a1f', '#e0620a', '#a03a00'],
};
// Which earlier frame the slowed world is taken from. If the camera has moved too far since then, step forward until the
// lagged frame still overlaps the current one (otherwise visible seams) — so fast pans slow the world less.
export function bgIndex(i, slow, A) {
  let b = Math.max(0, Math.min(i, Math.floor(i * (1 - Math.min(slow, 95) / 100))));
  if (A && A.cam[i]) { const lim = 0.05 * A.gw, ci = A.cam[i];
    while (b < i && Math.hypot(ci[0] - (A.cam[b] || ci)[0], ci[1] - (A.cam[b] || ci)[1]) * A.camScale > lim) b += Math.max(1, ((i - b) / 4) | 0); }
  return Math.min(b, i);
}
const mix = (a, b, t) => a + (b - a) * t;
function hex(c) { return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)]; }
function palAt(name, t) { const P = PALETTES[name], x = Math.min(0.9999, Math.max(0, t)) * (P.length - 1), i = x | 0, f = x - i, a = hex(P[i]), b = hex(P[i + 1]); return `rgb(${mix(a[0], b[0], f) | 0},${mix(a[1], b[1], f) | 0},${mix(a[2], b[2], f) | 0})`; }

// world grade LUT: luma → dark green … neon green … mint
const GRADE = (() => { const l = new Uint8ClampedArray(256 * 3); const stops = [[0, [3, 22, 12]], [80, [14, 110, 56]], [160, [56, 245, 128]], [255, [200, 255, 225]]];
  for (let v = 0; v < 256; v++) { let k = 0; while (k < stops.length - 2 && v > stops[k + 1][0]) k++; const [v0, c0] = stops[k], [v1, c1] = stops[k + 1], t = Math.min(1, Math.max(0, (v - v0) / (v1 - v0)));
    for (let c = 0; c < 3; c++) l[v * 3 + c] = mix(c0[c], c1[c], t); } return l; })();

const cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

export class Renderer {
  constructor(out, A) {
    this.out = out; this.ctx = out.getContext('2d', { willReadFrequently: true }); this.A = A; this.W = out.width; this.H = out.height;
    this.sc = this.W / A.gw; this.ring = new Map();
    this.cur = cv(this.W, this.H); this.cx = this.cur.getContext('2d');
    this.bg = cv(this.W, this.H); this.bx = this.bg.getContext('2d', { willReadFrequently: true });
    this.tmp = cv(this.W, this.H); this.tx = this.tmp.getContext('2d');
    this.mg = cv(A.gw, A.gh); this.mgx = this.mg.getContext('2d');
    this.region = cv(this.W, this.H); this.rx = this.region.getContext('2d');
    this.mi = this.mgx.createImageData(A.gw, A.gh);
    this.lut = new Uint8ClampedArray(256); for (let v = 0; v < 256; v++) { const x = v / 255; this.lut[v] = Math.min(255, Math.max(0, ((x - 0.5) * 1.5 + 0.5) * 255)); }
  }
  reset() { this.ring.clear(); }
  maskCanvas(i) { const m = this.A.masks[i]; if (!m) return null; const d = this.mi.data; for (let p = 0, q = 3; p < m.length; p++, q += 4) d[q] = this.lut[m[p]]; this.mgx.putImageData(this.mi, 0, 0); return this.mg; }

  // Cut the live person out of `cur` and keep it (plus a posterised grey copy for ghosts).
  makeCutout(i) {
    const A = this.A, box = A.boxes[i], mc = this.maskCanvas(i); if (!box || !mc) return null;
    const pad = 4, gx0 = Math.max(0, box[0] - pad), gy0 = Math.max(0, box[1] - pad), gx1 = Math.min(A.gw, box[2] + pad), gy1 = Math.min(A.gh, box[3] + pad);
    const x = Math.floor(gx0 * this.sc), y = Math.floor(gy0 * this.sc), w = Math.max(2, Math.ceil((gx1 - gx0) * this.sc)), h = Math.max(2, Math.ceil((gy1 - gy0) * this.sc));
    const c = cv(w, h), c2 = c.getContext('2d');
    c2.drawImage(this.cur, x, y, w, h, 0, 0, w, h); c2.globalCompositeOperation = 'destination-in';
    c2.drawImage(mc, gx0, gy0, gx1 - gx0, gy1 - gy0, 0, 0, w, h);
    // posterised luma (4 bands) keeping alpha
    const id = c2.getImageData(0, 0, w, h), d = id.data;
    for (let p = 0; p < d.length; p += 4) { const l = (d[p] * 77 + d[p + 1] * 150 + d[p + 2] * 29) >> 8, s = l < 70 ? 120 : l < 125 ? 175 : l < 185 ? 225 : 255; d[p] = d[p + 1] = d[p + 2] = s; }
    const g = cv(w, h); g.getContext('2d').putImageData(id, 0, 0);
    return { c, g, x, y, w, h };
  }

  // Rebuild trail history after a seek: cut out the frames the trail will need (needs a seek function).
  // Which past frames get a ghost: walk back along the path and drop one wherever the subject has moved ≥ `gap` since the last ghost
  // (distance-based, so copies are left behind along the path instead of piling up). Uses precomputed boxes + camera, no pixels.
  ghostPicks(i, S) {
    const A = this.A, b = A.boxes[i]; if (!b) return [];
    const cI = A.cam[i] || [0, 0], cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
    const gap = (S.spacing / 100) * Math.max((b[2] - b[0]) * 0.6, (b[3] - b[1]) * 0.35), picks = []; let lx = cx, ly = cy;
    for (let k = i - 1; k >= Math.max(0, i - 150) && picks.length < S.trailLen; k--) {
      const bk = A.boxes[k]; if (!bk) continue;
      const cK = A.cam[k] || [0, 0], ox = (cI[0] - cK[0]) * A.camScale, oy = (cI[1] - cK[1]) * A.camScale;
      const px = (bk[0] + bk[2]) / 2 + ox, py = (bk[1] + bk[3]) / 2 + oy;
      if (Math.hypot(px - lx, py - ly) >= gap) { picks.push({ k, dx: ox * this.sc, dy: oy * this.sc }); lx = px; ly = py; }
    }
    return picks;
  }
  // Rebuild trail history after a seek: cut out just the frames the trail needs.
  async prime(i, video, S, seekFn) {
    for (const { k } of this.ghostPicks(i, S).reverse()) {
      if (this.ring.has(k)) continue;
      await seekFn(video, (k + 0.5) / this.A.fps); this.cx.drawImage(video, 0, 0, this.W, this.H);
      const e = this.makeCutout(k); if (e) { e.c = null; this.ring.set(k, e); }
    }
  }

  // frame i, `src` = the video frame at i, `bgSrc` = lagging video (or null), bgIdx its frame index
  draw(i, src, bgSrc, bgIdx, S, time = 0) {
    const { W, H, ctx, A } = this; this.cx.drawImage(src, 0, 0, W, H);
    const green = S.green / 100;
    // 1. world: lagging frame, with the lagged person's silhouette patched from the current frame
    this.bx.drawImage(this.cur, 0, 0);
    if (bgSrc && S.slow > 0 && bgIdx !== i) {
      // align the lagged frame to the current camera (so only the world's own motion lags), exposed edges keep the current frame
      const cI = A.cam[i] || [0, 0], cB = A.cam[bgIdx] || [0, 0], kk = A.camScale * this.sc, ox = (cI[0] - cB[0]) * kk, oy = (cI[1] - cB[1]) * kk;
      this.bx.drawImage(bgSrc, ox, oy, W, H);
      const mc = this.maskCanvas(Math.max(0, Math.min(A.n - 1, bgIdx)));
      if (mc) {
        const r = this.rx; r.clearRect(0, 0, W, H); r.filter = `blur(${Math.round(W / 90)}px)`;
        for (let k = 0; k < 4; k++) r.drawImage(mc, ox, oy, W, H); r.filter = 'none';
        this.tx.globalCompositeOperation = 'copy'; this.tx.drawImage(this.cur, 0, 0); this.tx.globalCompositeOperation = 'destination-in'; this.tx.drawImage(this.region, 0, 0); this.tx.globalCompositeOperation = 'source-over';
        this.bx.drawImage(this.tmp, 0, 0);
      }
    }
    // 2. grade (gradient map) blended by intensity
    if (green > 0) {
      const id = this.bx.getImageData(0, 0, W, H), d = id.data;
      for (let p = 0; p < d.length; p += 4) { const l = (255 * Math.pow(((d[p] * 77 + d[p + 1] * 150 + d[p + 2] * 29) >> 8) / 255, 1.5)) | 0, o = l * 3;
        d[p] = d[p] + (GRADE[o] - d[p]) * green; d[p + 1] = d[p + 1] + (GRADE[o + 1] - d[p + 1]) * green; d[p + 2] = d[p + 2] + (GRADE[o + 2] - d[p + 2]) * green; }
      this.bx.putImageData(id, 0, 0);
    }
    ctx.globalCompositeOperation = 'source-over'; ctx.drawImage(this.bg, 0, 0);
    // 3. trail: ghosts of past silhouettes (oldest first), anchored to the world via camera motion
    const live = this.makeCutout(i);
    const picks = this.ghostPicks(i, S), L = Math.max(1, S.trailLen);
    for (let q = picks.length - 1; q >= 0; q--) {
      const { k, dx, dy } = picks[q], e = this.ring.get(k); if (!e) continue;
      const gt = this.tintGhost(e, palAt(S.palette, q / Math.max(1, L - 1)));
      ctx.globalAlpha = Math.min(1, 1.0 * Math.pow(1 - q / (L + 3), 0.9));
      ctx.drawImage(gt, e.x + dx, e.y + dy);
    }
    ctx.globalAlpha = 1;
    // 4. live subject, natural colour, with a faint cool rim
    if (live) { ctx.save(); ctx.filter = 'brightness(1.35) saturate(1.15) contrast(1.08)'; ctx.shadowColor = 'rgba(80,255,230,.55)'; ctx.shadowBlur = Math.max(4, W / 160); ctx.drawImage(live.c, live.x, live.y); ctx.restore(); }
    // 5. particles
    if (S.particles) this.particles(i, green);
    if (live) { live.c = null; this.ring.set(i, live); }
    for (const k of this.ring.keys()) if (k < i - 150 || k > i + 4) this.ring.delete(k);
  }
  tintGhost(e, color) {
    if (!e.t) { e.t = cv(e.w, e.h); e.tx = e.t.getContext('2d'); }
    const t = e.tx; t.globalCompositeOperation = 'source-over'; t.clearRect(0, 0, e.w, e.h); t.drawImage(e.g, 0, 0);
    t.globalCompositeOperation = 'multiply'; t.fillStyle = color; t.fillRect(0, 0, e.w, e.h);
    t.globalCompositeOperation = 'destination-in'; t.drawImage(e.g, 0, 0); t.globalCompositeOperation = 'source-over';
    return e.t;
  }
  particles(i, green) {
    const { ctx, W, H } = this, N = 70; ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (let p = 0; p < N; p++) {
      const r1 = Math.sin(p * 91.7) * 0.5 + 0.5, r2 = Math.sin(p * 47.3 + 2) * 0.5 + 0.5, r3 = Math.sin(p * 13.1 + 5) * 0.5 + 0.5;
      const x = ((r1 + Math.sin(i * 0.01 * (0.3 + r3) + p) * 0.02) % 1) * W, y = (((r2 - i * 0.0009 * (0.4 + r3)) % 1) + 1) % 1 * H, s = (0.6 + r3 * 2.4) * (W / 640);
      ctx.fillStyle = `rgba(${green > 0.3 ? '120,255,150' : '255,255,255'},${0.25 + 0.5 * r3})`; ctx.beginPath(); ctx.arc(x, y, s, 0, 6.283); ctx.fill();
    }
    ctx.restore();
  }
}
