// Pass 2 → file: re-render every frame sequentially and encode with WebCodecs into WebM (no dropped frames).
import { Muxer, ArrayBufferTarget } from '../vendor/webm-muxer.mjs';
import { seek } from './video.js';
import { bgIndex } from './render.js';

export async function pickCodec(w, h, fps) {
  if (!('VideoEncoder' in window)) return null;
  for (const codec of ['vp09.00.40.08', 'vp09.00.10.08', 'vp8']) {
    const cfg = { codec, width: w, height: h, bitrate: Math.round(w * h * fps * 0.18), framerate: fps };
    try { const r = await VideoEncoder.isConfigSupported(cfg); if (r.supported) return { cfg, name: codec.startsWith('vp09') ? 'V_VP9' : 'V_VP8' }; } catch {}
  }
  return null;
}

export async function exportWebm({ A, video, bgVideo, renderer, settings, onProgress = () => {}, signal }) {
  const { width: w, height: h } = renderer.out, fps = A.fps, c = await pickCodec(w, h, fps);
  if (!c) throw new Error('This browser cannot encode video (WebCodecs). Try a recent Chrome or Edge.');
  const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: c.name, width: w, height: h, frameRate: fps } });
  let err = null; const enc = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => (err = e) });
  enc.configure(c.cfg); renderer.reset();
  let lastBg = -1;
  for (let i = 0; i < A.n; i++) {
    if (signal?.aborted) { enc.close(); throw new DOMException('aborted', 'AbortError'); }
    if (err) throw err;
    await seek(video, (i + 0.5) / A.fps);
    const bi = bgIndex(i, settings.slow, A); if (bi !== lastBg) { await seek(bgVideo, (bi + 0.5) / A.fps); lastBg = bi; }
    renderer.draw(i, video, bgVideo, bi, settings, i / A.fps);
    const f = new VideoFrame(renderer.out, { timestamp: Math.round((i * 1e6) / fps), duration: Math.round(1e6 / fps) });
    enc.encode(f, { keyFrame: i % 60 === 0 }); f.close();
    while (enc.encodeQueueSize > 6) await new Promise((r) => setTimeout(r, 4));
    if (i % 2 === 0) { onProgress((i + 1) / A.n); await new Promise((r) => setTimeout(r)); }
  }
  await enc.flush(); muxer.finalize(); enc.close();
  return new Blob([muxer.target.buffer], { type: 'video/webm' });
}
