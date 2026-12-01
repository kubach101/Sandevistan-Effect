// TEMPO//BREAK — UI wiring (milestone 1: upload + playback + settings)
const $ = (id) => document.getElementById(id);
const els = { file: $('file'), drop: $('drop'), src: $('src'), view: $('view'), play: $('play'), seek: $('seek'),
  time: $('time'), status: $('status'), analyse: $('analyse'), exportBtn: $('export'), reset: $('reset') };
const ctx = els.view.getContext('2d');

export const DEFAULTS = { trailLen: 9, spacing: 3, slow: 55, green: 80, palette: 'cyan', precision: 'accurate', particles: true };
export const settings = { ...DEFAULTS };

const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const setStatus = (t) => (els.status.textContent = t);

function bindSettings() {
  for (const k of Object.keys(DEFAULTS)) {
    const el = $(k), out = $('o_' + k);
    const read = () => {
      settings[k] = el.type === 'checkbox' ? el.checked : el.type === 'range' ? +el.value : el.value;
      if (out) out.textContent = k === 'spacing' ? settings[k] + ' f' : k === 'trailLen' ? settings[k] : settings[k] + '%';
      document.dispatchEvent(new CustomEvent('settings', { detail: { key: k } }));
    };
    el.addEventListener('input', read); read();
  }
  els.reset.addEventListener('click', () => {
    for (const [k, v] of Object.entries(DEFAULTS)) { const el = $(k); el.type === 'checkbox' ? (el.checked = v) : (el.value = v); el.dispatchEvent(new Event('input')); }
  });
}

function drawFrame() {
  const v = els.src; if (!v.videoWidth) return;
  ctx.drawImage(v, 0, 0, els.view.width, els.view.height);
}

function loadFile(f) {
  if (!f || !f.type.startsWith('video/')) { setStatus('ERROR — NOT A VIDEO FILE'); return; }
  const url = URL.createObjectURL(f);
  const v = els.src; v.src = url;
  v.onloadedmetadata = () => {
    const w = v.videoWidth, h = v.videoHeight, k = Math.min(1, 1280 / Math.max(w, h));
    els.view.width = Math.round((w * k) / 2) * 2; els.view.height = Math.round((h * k) / 2) * 2;
    els.view.parentElement.style.aspectRatio = `${w}/${h}`;
    els.drop.classList.add('hidden');
    for (const b of [els.play, els.seek, els.analyse]) b.disabled = false;
    setStatus(`LOADED — ${w}×${h} · ${fmt(v.duration)} · PRESS ANALYSE`);
    v.currentTime = 0; v.onseeked = drawFrame;
    document.dispatchEvent(new CustomEvent('videoloaded', { detail: { file: f } }));
  };
  v.onerror = () => setStatus('ERROR — BROWSER CANNOT DECODE THIS VIDEO');
}

els.file.addEventListener('change', () => loadFile(els.file.files[0]));
els.drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); els.file.click(); } });
els.drop.addEventListener('dragover', (e) => { e.preventDefault(); els.drop.classList.add('over'); });
els.drop.addEventListener('dragleave', () => els.drop.classList.remove('over'));
els.drop.addEventListener('drop', (e) => { e.preventDefault(); els.drop.classList.remove('over'); loadFile(e.dataTransfer.files[0]); });

els.play.addEventListener('click', () => { const v = els.src; v.paused ? v.play() : v.pause(); });
els.src.addEventListener('play', () => { els.play.textContent = '❚❚ Pause'; (function loop() { drawFrame(); if (!els.src.paused && !els.src.ended) (els.src.requestVideoFrameCallback ? els.src.requestVideoFrameCallback(loop) : requestAnimationFrame(loop)); })(); });
els.src.addEventListener('pause', () => (els.play.textContent = '▶ Play'));
els.src.addEventListener('timeupdate', () => {
  const v = els.src; els.seek.value = (v.currentTime / v.duration) * 1000 || 0; els.time.textContent = `${fmt(v.currentTime)} / ${fmt(v.duration)}`;
});
els.seek.addEventListener('input', () => { els.src.currentTime = (els.seek.value / 1000) * els.src.duration; });

// kicker decode effect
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
window.__tb = { els, settings, ctx, setStatus, drawFrame }; // exposed for tests
