// TEMPO//BREAK — UI wiring: upload → analyse → preview (frame-stepped, deterministic) → export
import { analyse } from './analyze.js';
import { Renderer, bgIndex as bgIdx } from './render.js';
import { exportWebm } from './export.js';
import { seek } from './video.js';

const $ = (id) => document.getElementById(id);
const els = { file: $('file'), drop: $('drop'), src: $('src'), bgv: $('bgv'), view: $('view'), play: $('play'), seek: $('seek'), time: $('time'), status: $('status'),
  analyse: $('analyse'), exportBtn: $('export'), reset: $('reset'), busy: $('busy'), bar: $('bar'), busyTxt: $('busyTxt'), cancel: $('cancel') };
const ctx = els.view.getContext('2d');
const MAX_SIDE = 960;

export const DEFAULTS = { trailLen: 9, spacing: 35, slow: 55, green: 80, palette: 'cyan', precision: 'accurate', particles: true };
export const settings = { ...DEFAULTS };
let A = null, R = null, curI = 0, playing = false, busy = false, abort = null, fileName = 'clip';

const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const setStatus = (t) => (els.status.textContent = t);
const setBusy = (on, txt) => { els.busy.hidden = !on; busy = on; if (txt) els.busyTxt.textContent = txt; };

// ---------- settings ----------
function bindSettings() {
  for (const k of Object.keys(DEFAULTS)) {
    const el = $(k), out = $('o_' + k);
    const read = () => {
      settings[k] = el.type === 'checkbox' ? el.checked : el.type === 'range' ? +el.value : el.value;
      if (out) out.textContent = k === 'trailLen' ? settings[k] : settings[k] + '%';
      if (A && !playing && !busy && k !== 'precision') schedule(k === 'trailLen' || k === 'spacing');
    };
    el.addEventListener('input', read); read();
  }
  els.reset.addEventListener('click', () => { for (const [k, v] of Object.entries(DEFAULTS)) { const el = $(k); el.type === 'checkbox' ? (el.checked = v) : (el.value = v); el.dispatchEvent(new Event('input')); } });
}
let timer = 0;
function schedule(needPrime) { clearTimeout(timer); timer = setTimeout(() => showFrame(curI, needPrime), 120); }

// ---------- rendering ----------
const bgIndex = (i) => bgIdx(i, settings.slow, A);
let lastBg = -2, rendering = Promise.resolve();
function showFrame(i, prime = false) {
  rendering = rendering.catch(() => {}).then(async () => {
    if (!A || !R) return;
    i = Math.max(0, Math.min(A.n - 1, i)); curI = i;
    if (prime) await R.prime(i, els.src, settings, seek);
    await seek(els.src, (i + 0.5) / A.fps);
    const bi = bgIndex(i); if (bi !== lastBg || prime) { await seek(els.bgv, (bi + 0.5) / A.fps); lastBg = bi; }
    R.draw(i, els.src, els.bgv, bi, settings);
    els.seek.value = (i / Math.max(1, A.n - 1)) * 1000; els.time.textContent = `${fmt(i / A.fps)} / ${fmt(A.n / A.fps)}`;
  }).catch((e) => { console.error(e); setStatus('RENDER ERROR — ' + e.message); });
  return rendering;
}
async function play() {
  if (playing) { playing = false; return; }
  playing = true; els.play.textContent = '❚❚ Pause';
  if (curI >= A.n - 1) curI = 0;
  await showFrame(curI, true);
  while (playing && curI < A.n - 1) { const t0 = performance.now(); await showFrame(curI + 1); const wait = 1000 / A.fps - (performance.now() - t0); if (wait > 0) await new Promise((r) => setTimeout(r, wait)); }
  playing = false; els.play.textContent = '▶ Play';
}

// ---------- load ----------
function loadFile(f) {
  if (!f || !f.type.startsWith('video/')) { setStatus('ERROR — NOT A VIDEO FILE'); return; }
  fileName = f.name.replace(/\.[^.]+$/, ''); A = R = null; playing = false; els.exportBtn.disabled = true;
  const url = URL.createObjectURL(f), v = els.src; v.src = url; els.bgv.src = url;
  v.onloadedmetadata = () => {
    const w = v.videoWidth, h = v.videoHeight, k = Math.min(1, MAX_SIDE / Math.max(w, h));
    els.view.width = Math.round((w * k) / 2) * 2; els.view.height = Math.round((h * k) / 2) * 2;
    els.view.parentElement.style.aspectRatio = `${w}/${h}`; els.drop.classList.add('hidden');
    for (const b of [els.play, els.seek, els.analyse]) b.disabled = false;
    const warn = v.duration > 30 ? ' · LONG CLIP — ANALYSIS WILL TAKE A WHILE' : ''; setStatus(`LOADED — ${w}×${h} · ${fmt(v.duration)} · PRESS ANALYSE${warn}`);
    seek(v, 0).then(() => ctx.drawImage(v, 0, 0, els.view.width, els.view.height));
  };
  v.onerror = () => setStatus('ERROR — BROWSER CANNOT DECODE THIS VIDEO');
}

// ---------- analyse ----------
async function runAnalysis() {
  playing = false; abort = new AbortController(); setBusy(true, 'ANALYSING — FINDING THE SUBJECT…'); els.bar.style.width = '0%';
  try {
    A = await analyse(els.src, { tight: settings.precision !== 'fast', stride: settings.precision === 'fast' ? 2 : 1, delegate: new URLSearchParams(location.search).has('cpu') ? 'CPU' : 'GPU', signal: abort.signal,
      onProgress: (p, s) => { els.bar.style.width = (p * 100).toFixed(0) + '%'; els.busyTxt.textContent = `ANALYSING ${(p * 100) | 0}% · ETA ${fmt(s / Math.max(p, 0.02) * (1 - p))}`; } });
    if (A.found < 0.2) { setStatus(`WARNING — SUBJECT FOUND IN ONLY ${(A.found * 100) | 0}% OF FRAMES. TRY A CLIP WHERE THE PERSON IS LARGER IN FRAME.`); }
    else setStatus(`READY — SUBJECT TRACKED IN ${(A.found * 100) | 0}% OF FRAMES · ${A.n} FRAMES @ ${A.fps} FPS`);
    R = new Renderer(els.view, A); lastBg = -2; curI = 0; els.exportBtn.disabled = false; setBusy(false);
    await showFrame(0, true);
  } catch (e) { setBusy(false); A = R = null; setStatus(e.name === 'AbortError' ? 'ANALYSIS CANCELLED' : 'ERROR — ' + e.message); console.error(e); }
}
async function runExport() {
  playing = false; await rendering; abort = new AbortController(); setBusy(true, 'RENDERING 0%');
  try {
    const blob = await exportWebm({ A, video: els.src, bgVideo: els.bgv, renderer: R, settings, signal: abort.signal,
      onProgress: (p) => { els.bar.style.width = (p * 100).toFixed(0) + '%'; els.busyTxt.textContent = `RENDERING ${(p * 100) | 0}%`; } });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${fileName}-tempobreak.webm`; a.click();
    setStatus(`EXPORTED — ${(blob.size / 1e6).toFixed(1)} MB WEBM (NO AUDIO)`);
  } catch (e) { setStatus(e.name === 'AbortError' ? 'EXPORT CANCELLED' : 'ERROR — ' + e.message); console.error(e); }
  setBusy(false); lastBg = -2; showFrame(curI, true);
}

// ---------- wiring ----------
els.file.addEventListener('change', () => loadFile(els.file.files[0]));
els.drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); els.file.click(); } });
els.drop.addEventListener('dragover', (e) => { e.preventDefault(); els.drop.classList.add('over'); });
els.drop.addEventListener('dragleave', () => els.drop.classList.remove('over'));
els.drop.addEventListener('drop', (e) => { e.preventDefault(); els.drop.classList.remove('over'); loadFile(e.dataTransfer.files[0]); });
els.analyse.addEventListener('click', runAnalysis);
els.exportBtn.addEventListener('click', runExport);
els.cancel.addEventListener('click', () => abort?.abort());
els.play.addEventListener('click', () => {
  if (A) return play();
  const v = els.src; v.paused ? v.play() : v.pause();
});
els.src.addEventListener('play', () => { if (A) return; els.play.textContent = '❚❚ Pause'; (function loop() { ctx.drawImage(els.src, 0, 0, els.view.width, els.view.height); if (!els.src.paused && !els.src.ended && !A) (els.src.requestVideoFrameCallback ? els.src.requestVideoFrameCallback(loop) : requestAnimationFrame(loop)); })(); });
els.src.addEventListener('pause', () => { if (!A) els.play.textContent = '▶ Play'; });
els.src.addEventListener('timeupdate', () => { if (A) return; const v = els.src; els.seek.value = (v.currentTime / v.duration) * 1000 || 0; els.time.textContent = `${fmt(v.currentTime)} / ${fmt(v.duration)}`; });
let seekTimer = 0;
els.seek.addEventListener('input', () => {
  if (!A) { els.src.currentTime = (els.seek.value / 1000) * els.src.duration; els.src.onseeked = () => ctx.drawImage(els.src, 0, 0, els.view.width, els.view.height); return; }
  playing = false; curI = Math.round((els.seek.value / 1000) * (A.n - 1)); showFrame(curI);
  clearTimeout(seekTimer); seekTimer = setTimeout(() => showFrame(curI, true), 300);
});

function scramble(el, dur = 600) {
  const final = el.dataset.text, chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/_#$%<>';
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const s = performance.now();
  (function t(n) { const p = Math.min((n - s) / dur, 1), k = Math.floor(p * final.length);
    el.textContent = final.slice(0, k) + [...final.slice(k)].map((c) => (c === ' ' ? ' ' : chars[(Math.random() * chars.length) | 0])).join('');
    if (p < 1) requestAnimationFrame(t); else el.textContent = final; })(s);
}
document.querySelectorAll('[data-scramble]').forEach((el) => { el.dataset.text = el.textContent; scramble(el); });

bindSettings();
window.__tb = { els, settings, get A() { return A; }, get R() { return R; }, showFrame, runAnalysis, runExport, setStatus };
