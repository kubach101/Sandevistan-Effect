// Video helpers: frame-accurate seeking and fps probing.
export function seek(v, t) {
  return new Promise((res) => {
    if (Math.abs(v.currentTime - t) < 1e-4 && v.readyState >= 2) return res();
    const done = () => { v.removeEventListener('seeked', done); res(); };
    v.addEventListener('seeked', done);
    v.currentTime = t;
  });
}

const COMMON = [23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60];
export async function probeFps(v) {
  if (!v.requestVideoFrameCallback) return 30;
  const times = [];
  v.muted = true; v.currentTime = 0; await seek(v, 0);
  await new Promise((res) => {
    let n = 0, guard = setTimeout(res, 2500);
    const cb = (_, md) => { times.push(md.mediaTime); if (++n < 14) v.requestVideoFrameCallback(cb); else { clearTimeout(guard); res(); } };
    v.requestVideoFrameCallback(cb); v.play().catch(res);
  });
  v.pause(); await seek(v, 0);
  const d = times.slice(1).map((t, i) => t - times[i]).filter((x) => x > 0.004).sort((a, b) => a - b);
  if (!d.length) return 30;
  const fps = 1 / d[Math.floor(d.length / 2)];
  return COMMON.reduce((b, c) => (Math.abs(c - fps) < Math.abs(b - fps) ? c : b), COMMON[0]);
}
