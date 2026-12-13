{
'use strict';
const $ = id => document.getElementById(id);
const API = 'https://generativelanguage.googleapis.com/v1beta';
const VERSION = '0.3';
const IS_APP = /KameraRehberApp/.test(navigator.userAgent) || !!window.AndroidApp;  // Android uygulaması içinde mi
const PROXY = 'https://kamera-rehber-api.kadraj-kopru.workers.dev'; // ortak anahtar burada gizli
const DEFAULT_MODEL = 'gemini-3.8-flash';
const MIN_GAP = 7000;          // ücretsiz limit için iki istek arası en az süre (ms)

// ---------- ayarlar ----------
const store = {
  get(k, d) { try { const v = localStorage.getItem('kr_' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('kr_' + k, JSON.stringify(v)); } catch {} }
};
const guessLang = () => {
  const n = (navigator.language || 'tr').slice(0, 2);
  return LANGS[n] ? n : 'tr';
};
const S = {
  lang: store.get('lang', guessLang()),
  key: store.get('key', ''),
  model: store.get('model', DEFAULT_MODEL),
  auto: store.get('auto2', false),   // otomatik tarama kotayı hızlı bitirir, varsayılan kapalı
  speak: store.get('speak', true),
  search: store.get('search2', false)   // ücretsiz kotada Google araması yok, varsayılan kapalı
};
const L = () => LANGS[S.lang] || LANGS.tr;
const t = k => L()[k] ?? LANGS.en[k] ?? k;

// ---------- durum ----------
const st = {
  stream: null, pos: null, addr: '', addrAt: null, heading: null,
  busy: false, lastCall: 0, lastSig: null, prevSig: null, stable: 0,
  pauseUntil: 0, rec: null, listening: false, searchOk: true, history: []
};

// ---------- dil ----------
function fillLangSelects() {
  const opts = Object.entries(LANGS).map(([k, v]) => `<option value="${k}">${v.name}</option>`).join('');
  for (const sel of [$('lang'), $('introLang')]) { sel.innerHTML = opts; sel.value = S.lang; }
}
function applyLang() {
  const l = L();
  document.documentElement.lang = S.lang;
  document.documentElement.dir = l.rtl ? 'rtl' : 'ltr';
  document.title = l.title;
  document.querySelectorAll('[data-t]').forEach(el => { el.textContent = t(el.dataset.t); });
  $('lang').value = $('introLang').value = S.lang;
  $('micBtn').querySelector('span').textContent = st.listening ? t('stop') : t('ask');
  renderLoc();
  renderResults();
  if (camState) showCamHelp(camState);
  if (!st.busy) setStatus(st.stream ? t('ready') : '');
  st.addrAt = null;            // adresi yeni dilde tekrar al
  if (st.pos) reverseGeocode();
}
function setLang(v) { S.lang = v; store.set('lang', v); applyLang(); }
$('lang').addEventListener('change', e => setLang(e.target.value));
$('introLang').addEventListener('change', e => setLang(e.target.value));

// ---------- durum satırı ----------
let statusTimer;
function setStatus(msg, kind = '') {
  const el = $('status');
  el.textContent = msg; el.className = kind;
  clearTimeout(statusTimer);
  if (kind === 'err') statusTimer = setTimeout(() => { if (!st.busy) setStatus(t('ready')); }, 8000);
}

// ---------- kamera ----------
const IN_APP = !IS_APP && /; wv\)|GitHub|FBAN|FBAV|Instagram|Line\/|Twitter|Telegram/i.test(navigator.userAgent);
let camState = '';   // '', 'ask', 'denied', 'inApp', 'noCam', 'insecure'
async function startCamera() {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) { showCamHelp(IN_APP ? 'inApp' : 'insecure'); $('camDiag').textContent = `v${VERSION} · no getUserMedia`; return false; }
  try {
    st.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      audio: false
    });
    $('cam').srcObject = st.stream;
    await $('cam').play().catch(() => {});
    hideCamHelp();
    setStatus(t('ready'));
    return true;
  } catch (e) {
    let state = 'ask';
    if (e.name === 'NotFoundError' || e.name === 'NotReadableError' || e.name === 'OverconstrainedError') state = 'noCam';
    else if (e.name === 'NotAllowedError' || e.name === 'SecurityError') {
      state = IN_APP ? 'inApp' : 'denied';
      try { const p = await navigator.permissions.query({ name: 'camera' }); if (p.state === 'prompt') state = 'ask'; } catch {}
    }
    showCamHelp(state);
    $('camDiag').textContent = `v${VERSION} · ${e.name}${e.message ? ': ' + e.message : ''}`;
    setStatus(t('camErr') + ' (' + e.name + ')', 'err');
    return false;
  }
}
function showCamHelp(state) {
  camState = state;
  $('camMsg').textContent = t({ ask: 'camAsk', denied: 'camDenied', inApp: 'inApp', noCam: 'noCam', insecure: 'insecure' }[state]);
  $('camSteps').innerHTML = state === 'denied' ? t('camSteps').split('|').map(x => `<li>${esc(x)}</li>`).join('') : '';
  $('camRetry').hidden = state === 'insecure' || state === 'inApp';
  $('camHelp').hidden = false;
}
function hideCamHelp() { camState = ''; $('camHelp').hidden = true; }
$('camRetry').addEventListener('click', () => startCamera());
$('camReload').addEventListener('click', () => location.reload());
// Kullanıcı ayarlardan izni açıp geri gelirse kendiliğinden tekrar dene
document.addEventListener('visibilitychange', () => { if (!document.hidden && camState && !st.stream) startCamera(); });
try {
  navigator.permissions?.query({ name: 'camera' }).then(p => { p.onchange = () => { if (p.state === 'granted' && !st.stream) startCamera(); }; }).catch(() => {});
} catch {}
function grabFrame(maxSide = 1024) {
  const v = $('cam');
  if (!v.videoWidth) return null;
  const s = Math.min(1, maxSide / Math.max(v.videoWidth, v.videoHeight));
  const c = $('snap');
  c.width = Math.round(v.videoWidth * s); c.height = Math.round(v.videoHeight * s);
  c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.8).split(',')[1];
}

// ---------- konum ----------
function startLocation() {
  if (!('geolocation' in navigator)) { renderLoc(); return; }
  navigator.geolocation.watchPosition(p => {
    st.pos = { lat: p.coords.latitude, lon: p.coords.longitude, acc: Math.round(p.coords.accuracy) };
    renderLoc();
    reverseGeocode();
  }, () => { st.pos = null; renderLoc(); }, { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 });
}
function distM(a, b) {
  const R = 6371e3, r = Math.PI / 180;
  const x = (b.lon - a.lon) * r * Math.cos((a.lat + b.lat) / 2 * r), y = (b.lat - a.lat) * r;
  return Math.hypot(x, y) * R;
}
let geoBusy = false;
async function reverseGeocode() {
  if (!st.pos || geoBusy) return;
  if (st.addrAt && distM(st.addrAt, st.pos) < 40) return;
  geoBusy = true;
  const at = { ...st.pos };
  try {
    const u = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&lat=${at.lat}&lon=${at.lon}&accept-language=${S.lang}`;
    const r = await fetch(u);
    if (r.ok) {
      const j = await r.json();
      st.addr = j.display_name || '';
      st.addrAt = at;
      renderLoc();
    }
  } catch {}
  geoBusy = false;
}
function renderLoc() {
  const chip = $('locChip');
  if (!st.pos) { $('locText').textContent = 'geolocation' in navigator ? t('locWait') : t('locOff'); chip.title = ''; return; }
  const short = st.addr ? st.addr.split(',').slice(0, 2).join(',').trim() : `${st.pos.lat.toFixed(4)}, ${st.pos.lon.toFixed(4)}`;
  $('locText').textContent = short;
  chip.title = (st.addr || '') + ` (±${st.pos.acc} m)`;
}

// ---------- pusula ----------
const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
function onOrient(e) {
  let h = null;
  if (typeof e.webkitCompassHeading === 'number') h = e.webkitCompassHeading;
  else if (e.absolute && typeof e.alpha === 'number') h = 360 - e.alpha;
  if (h === null) return;
  // ekran yatay ise düzelt
  const so = (screen.orientation && screen.orientation.angle) || 0;
  st.heading = Math.round((h + so + 360) % 360);
  $('dirChip').hidden = false;
  $('dirText').textContent = `${st.heading}° ${DIRS[Math.round(st.heading / 45) % 8]}`;
}
async function startCompass() {
  try {
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      const r = await DeviceOrientationEvent.requestPermission();
      if (r !== 'granted') return;
      window.addEventListener('deviceorientation', onOrient);
    } else if ('ondeviceorientationabsolute' in window) {
      window.addEventListener('deviceorientationabsolute', onOrient);
    } else {
      window.addEventListener('deviceorientation', onOrient);
    }
  } catch {}
}

// ---------- Gemini ----------
function buildPrompt(question) {
  const l = L();
  const lines = [
    'You are a friendly, expert live guide inside a phone camera app.',
    'The user is pointing their phone camera at something right now. Identify what is in the photo: a landmark, building, street, square, natural feature, plant, animal, food, product, artwork, sign or text, or anything else.',
    'Use the location context below to pinpoint exactly which place or landmark it is.'
  ];
  if (st.pos) {
    lines.push(`GPS: ${st.pos.lat.toFixed(6)}, ${st.pos.lon.toFixed(6)} (accuracy about ${st.pos.acc} m).`);
    if (st.addr) lines.push(`Nearest address: ${st.addr}.`);
  } else lines.push('Location is not available.');
  if (st.heading !== null) lines.push(`The camera is facing about ${st.heading}° (${DIRS[Math.round(st.heading / 45) % 8]}).`);
  lines.push(`Local time: ${new Date().toLocaleString('en-GB')}.`);
  lines.push(
    `Reply ONLY in ${l.ai}.`,
    'Format: the first line is "# " followed by the name of what you see. Then 3 to 6 lines that start with "- ", each a short, interesting and useful fact (what it is, history, dates, why it matters, a practical tip for a visitor). At most 120 words in total. Plain text, no tables, no links.',
    'Be honest: if you are not sure, say what it most likely is and that you are not certain. Never invent facts. If the photo is too dark or blurry, say so in one short sentence.'
  );
  if (question) lines.push(`The user also asks: "${question}". Answer this question first, directly, after the title line, then add facts.`);
  return lines.join('\n');
}
function extractText(j) {
  const parts = j?.candidates?.[0]?.content?.parts || [];
  return parts.map(p => p.text || '').join('').trim();
}
// Ücretsiz katmanda her modelin günlük kotası ayrı. Kota dolunca sıradaki modele geç.
const CHAIN = ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-flash-lite-latest',
  'gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-flash-latest'];
const skipUntil = {};
async function callGemini(parts) {
  const model = S.model.replace(/^models\//, '');
  const body = { contents: [{ role: 'user', parts }], generationConfig: { temperature: 0.4, maxOutputTokens: 700 } };
  const useSearch = S.search && st.searchOk;
  if (useSearch) body.tools = [{ google_search: {} }];
  let r, j, used = model;
  if (S.key) {
    // Kendi anahtarınla doğrudan Google'a
    const now = Date.now();
    const order = [model, ...CHAIN.filter(m => m !== model)].filter(m => (skipUntil[m] || 0) < now).slice(0, 5);
    for (const m of order) {
      used = m;
      try {
        r = await fetch(`${API}/models/${encodeURIComponent(m)}:generateContent`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': S.key },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(12000)     // takılan modeli bekleme, sıradakine geç
        });
      } catch (e) { skipUntil[m] = now + 10 * 60e3; r = null; continue; }
      j = await r.json().catch(() => ({}));
      if (r.status === 429 && !useSearch) { skipUntil[m] = now + (/per ?day|PerDay/i.test(JSON.stringify(j)) ? 3 * 3600e3 : 60e3); continue; }
      if (r.status === 404) { skipUntil[m] = now + 24 * 3600e3; continue; }
      break;
    }
  } else {
    // Ortak API (sıradaki modele geçmeyi sunucu yapar)
    r = await fetch(`${PROXY}/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, body }),
      signal: AbortSignal.timeout(75000)
    }).catch(e => { const err = new Error(e.name === 'TimeoutError' ? 'timeout' : e.message); err.status = 504; throw err; });
    j = await r.json().catch(() => ({}));
    used = r.headers.get('X-Model') || model;
  }
  if (!r) { const err = new Error('timeout'); err.status = 504; throw err; }
  if (!r.ok) {
    const msg = j?.error?.message || r.statusText;
    // arama aracı desteklenmiyorsa ya da kotası yoksa aramasız tekrar dene
    if (useSearch && (r.status === 429 || (r.status === 400 && /tool|search|grounding/i.test(msg)))) { st.searchOk = false; return callGemini(parts); }
    const err = new Error(msg.split('\n')[0].slice(0, 160)); err.status = r.status; throw err;
  }
  const text = extractText(j);
  if (!text) throw new Error(j?.promptFeedback?.blockReason || j?.candidates?.[0]?.finishReason || 'empty');
  st.usedModel = used;
  return text;
}
async function analyze({ question = '', audio = null, manual = false } = {}) {
  if (st.busy) return;
  const img = grabFrame();
  if (!img) return;
  st.busy = true; st.lastCall = Date.now(); st.lastSig = signature();
  document.body.classList.add('busy');
  setStatus(t('analyzing'));
  const parts = [{ text: buildPrompt(question || (audio ? '(spoken question in the attached audio)' : '')) },
                 { inline_data: { mime_type: 'image/jpeg', data: img } }];
  if (audio) parts.push({ inline_data: { mime_type: audio.mime, data: audio.data } });
  try {
    const text = await callGemini(parts);
    addResult(text, question, 'data:image/jpeg;base64,' + img, st.usedModel);
    setStatus(t('ready'));
    if (S.speak) speak(text);
  } catch (e) {
    if (e.status === 429) { st.pauseUntil = Date.now() + 30000; setStatus(t('rateLimit'), 'err'); }
    else if (e.status === 504) setStatus(`${t('error')}: ${t('slow')}`, 'err');
    else if (e.status === 404) setStatus(`${t('error')}: model "${S.model}" ? → ${t('settings')}`, 'err');
    else setStatus(`${t('error')}: ${e.message}`, 'err');
  } finally {
    st.busy = false;
    document.body.classList.remove('busy');
  }
}

// ---------- sonuçlar ----------
const esc = s => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function md(text) {
  let html = '', inList = false;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const fmt = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\*(.+?)\*/g, '<em>$1</em>');
    if (/^[-*•]\s+/.test(line)) {
      if (!inList) { html += '<ul>'; inList = true; }
      html += `<li>${fmt(line.replace(/^[-*•]\s+/, ''))}</li>`;
      continue;
    }
    if (inList) { html += '</ul>'; inList = false; }
    if (/^#+\s*/.test(line)) html += `<h3>${fmt(line.replace(/^#+\s*/, ''))}</h3>`;
    else html += `<p>${fmt(line)}</p>`;
  }
  return html + (inList ? '</ul>' : '');
}
const plain = s => s.replace(/^#+\s*/gm, '').replace(/^[-*•]\s+/gm, '').replace(/\*\*?/g, '');
function addResult(text, question, thumb, model) {
  st.history.unshift({ text, question, thumb, model, time: new Date() });
  st.history = st.history.slice(0, 12);
  renderResults();
  $('results').scrollTop = 0;
}
function renderResults() {
  $('results').innerHTML = st.history.map((h, i) => `
    <article class="res${i ? ' old' : ''}">
      <img src="${h.thumb}" alt="">
      <div class="body" dir="auto">
        ${h.question ? `<p class="q"><b>${esc(t('you'))}:</b> ${esc(h.question)}</p>` : ''}
        ${md(h.text)}
        <div class="acts">
          <time>${h.time.toLocaleTimeString(S.lang, { hour: '2-digit', minute: '2-digit' })}${h.model ? ' · ' + esc(h.model) : ''}</time>
          <button class="mini" data-act="speak" data-i="${i}">${esc(t('speak'))}</button>
          <button class="mini" data-act="copy" data-i="${i}">${esc(t('copy'))}</button>
        </div>
      </div>
    </article>`).join('');
}
$('results').addEventListener('click', async e => {
  const b = e.target.closest('button[data-act]'); if (!b) return;
  const h = st.history[+b.dataset.i]; if (!h) return;
  if (b.dataset.act === 'speak') speak(h.text, true);
  else {
    try { await navigator.clipboard.writeText(plain(h.text)); b.textContent = t('copied'); } catch {}
  }
});

// ---------- sesli okuma ----------
function speak(text, force = false) {
  if (IS_APP && window.AndroidApp) {
    window.AndroidApp.stop();
    if (force || S.speak) window.AndroidApp.speak(plain(text), L().speech);
    return;
  }
  if (!('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  if (!force && !S.speak) return;
  const u = new SpeechSynthesisUtterance(plain(text));
  u.lang = L().speech;
  const v = speechSynthesis.getVoices().find(v => v.lang && v.lang.toLowerCase().startsWith(S.lang));
  if (v) u.voice = v;
  u.rate = 1.02;
  speechSynthesis.speak(u);
}

// ---------- mikrofon ----------
const SR = IS_APP ? null : (window.SpeechRecognition || window.webkitSpeechRecognition);
function setListening(on) {
  st.listening = on;
  $('micBtn').classList.toggle('on', on);
  $('micBtn').querySelector('span').textContent = on ? t('stop') : t('ask');
  if (on) setStatus(t('listening'));
}
function startListening() {
  if (IS_APP && window.AndroidApp) window.AndroidApp.stop(); else if ('speechSynthesis' in window) speechSynthesis.cancel();
  if (SR) {
    const rec = new SR();
    rec.lang = L().speech; rec.interimResults = true; rec.maxAlternatives = 1; rec.continuous = false;
    let finalText = '';
    rec.onresult = e => {
      let txt = '';
      for (const r of e.results) { txt += r[0].transcript; if (r.isFinal) finalText = txt; }
      setStatus('“' + txt + '”');
    };
    rec.onerror = e => { setListening(false); if (e.error !== 'no-speech' && e.error !== 'aborted') setStatus(`${t('error')}: ${e.error}`, 'err'); };
    rec.onend = () => {
      setListening(false);
      st.rec = null;
      const q = finalText.trim();
      if (q) analyze({ question: q, manual: true }); else if (!st.busy) setStatus(t('ready'));
    };
    st.rec = rec; setListening(true); rec.start();
  } else recordAudio();
}
// Konuşma tanıma yoksa (ör. Android uygulaması) sesi WAV olarak kaydedip doğrudan Gemini'ye gönder
async function recordAudio() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC || !navigator.mediaDevices?.getUserMedia) { setStatus(t('micUnsupported'), 'err'); return; }
  try {
    const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    const ctx = new AC();
    const src = ctx.createMediaStreamSource(s);
    const proc = ctx.createScriptProcessor(4096, 1, 1);
    const chunks = [];
    proc.onaudioprocess = e => chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
    src.connect(proc); proc.connect(ctx.destination);
    let done = false;
    const finish = () => {
      if (done) return; done = true;
      proc.disconnect(); src.disconnect(); s.getTracks().forEach(tr => tr.stop());
      const rate = ctx.sampleRate; ctx.close();
      setListening(false); st.rec = null;
      const data = toWav(chunks, rate, 16000);
      if (chunks.length < 4) { setStatus(t('ready')); return; }
      analyze({ audio: { mime: 'audio/wav', data }, manual: true });
    };
    st.rec = { stop: finish };
    setListening(true);
    setTimeout(finish, 12000);
  } catch (e) { setListening(false); setStatus(`${t('error')}: ${e.name}`, 'err'); }
}
function toWav(chunks, inRate, outRate) {
  const len = chunks.reduce((n, c) => n + c.length, 0), all = new Float32Array(len);
  let o = 0; for (const c of chunks) { all.set(c, o); o += c.length; }
  const ratio = inRate / outRate, n = Math.floor(len / ratio);
  const buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const w = (p, str) => { for (let i = 0; i < str.length; i++) v.setUint8(p + i, str.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, outRate, true); v.setUint32(28, outRate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    const x = Math.max(-1, Math.min(1, all[Math.floor(i * ratio)]));
    v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true);
  }
  let bin = ''; const bytes = new Uint8Array(buf);
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
$('micBtn').addEventListener('click', () => { if (st.listening && st.rec) st.rec.stop(); else startListening(); });

// ---------- otomatik tarama ----------
// Görüntünün küçük gri bir "imzası": sahne değişti mi, kamera sabit mi anlamak için
const sigCanvas = document.createElement('canvas');
sigCanvas.width = 32; sigCanvas.height = 24;
const sigCtx = sigCanvas.getContext('2d', { willReadFrequently: true });
function signature() {
  const v = $('cam'); if (!v.videoWidth) return null;
  sigCtx.drawImage(v, 0, 0, 32, 24);
  const d = sigCtx.getImageData(0, 0, 32, 24).data, out = new Uint8Array(768);
  for (let i = 0; i < 768; i++) out[i] = (d[i * 4] * 3 + d[i * 4 + 1] * 6 + d[i * 4 + 2]) / 10;
  return out;
}
function diff(a, b) {
  if (!a || !b) return 255;
  let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
  return s / a.length;
}
function tick() {
  if (!st.stream || document.hidden) return;
  const sig = signature(); if (!sig) return;
  const moving = diff(sig, st.prevSig);
  st.prevSig = sig;
  st.stable = moving < 7 ? st.stable + 1 : 0;
  if (!S.auto || st.busy || st.listening || $('settings').open) return;
  const changed = diff(sig, st.lastSig) > 16;
  if (!changed) return;
  if (st.stable < 2) { if (moving >= 7) setStatus(t('holdStill')); return; }
  const now = Date.now();
  if (now < st.pauseUntil || now - st.lastCall < MIN_GAP) return;
  analyze();
}
setInterval(tick, 700);
function renderAuto() {
  $('autoBtn').setAttribute('aria-pressed', String(S.auto));
  document.body.classList.toggle('auto', S.auto);
}
$('autoBtn').addEventListener('click', () => { S.auto = !S.auto; store.set('auto2', S.auto); renderAuto(); });
$('scanBtn').addEventListener('click', () => {
  if (Date.now() - st.lastCall < 1500) return;
  analyze({ manual: true });
});

// ---------- ayarlar ----------
function openSettings() {
  $('keyIn').value = S.key; $('modelIn').value = S.model;
  $('autoIn').checked = S.auto; $('speakIn').checked = S.speak; $('searchIn').checked = S.search;
  if (!$('settings').open) $('settings').showModal();
}
$('openSettings').addEventListener('click', openSettings);
$('setForm').addEventListener('submit', e => {
  if (e.submitter && e.submitter.value !== 'save') return;
  S.key = $('keyIn').value.trim(); store.set('key', S.key);
  S.model = ($('modelIn').value.trim() || DEFAULT_MODEL).replace(/^models\//, ''); store.set('model', S.model);
  S.auto = $('autoIn').checked; store.set('auto2', S.auto);
  S.speak = $('speakIn').checked; store.set('speak', S.speak);
  S.search = $('searchIn').checked; store.set('search2', S.search);
  st.searchOk = true;
  renderAuto();
  setStatus(t('saved'));
});
$('loadModels').addEventListener('click', async () => {
  const key = $('keyIn').value.trim();
  try {
    const r = key
      ? await fetch(`${API}/models?pageSize=200`, { headers: { 'x-goog-api-key': key } })
      : await fetch(`${PROXY}/models`);
    const j = await r.json();
    if (!r.ok) throw new Error(j?.error?.message || r.statusText);
    const names = (j.models || [])
      .filter(m => (m.supportedGenerationMethods || []).includes('generateContent') && /gemini/.test(m.name))
      .map(m => m.name.replace(/^models\//, ''))
      .sort((a, b) => (/flash/.test(b) - /flash/.test(a)) || b.localeCompare(a, 'en', { numeric: true }));
    $('models').innerHTML = names.map(n => `<option value="${esc(n)}">`).join('');
    $('loadModels').textContent = `${names.length} ${t('modelsLoaded')}`;
    const best = names.find(n => n === DEFAULT_MODEL) || names.find(n => /flash/.test(n) && !/lite|tts|image|live|audio|embed/.test(n));
    if (best && !names.includes($('modelIn').value.trim())) $('modelIn').value = best;
  } catch (e) { $('loadModels').textContent = `${t('error')}: ${e.message}`; }
});

// ---------- başlat ----------
$('startBtn').addEventListener('click', async () => {
  $('intro').hidden = true;
  startCompass();
  startLocation();
  // sesli okumanın telefonda çalışması için kullanıcı dokunuşunda bir kez "uyandır"
  if ('speechSynthesis' in window) { speechSynthesis.speak(new SpeechSynthesisUtterance('')); speechSynthesis.getVoices(); }
  await startCamera();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return;
  if (IS_APP && window.AndroidApp) window.AndroidApp.stop(); else if ('speechSynthesis' in window) speechSynthesis.cancel();
});
// Android uygulaması izin verilince bunu çağırır
window.__appPermsChanged = () => { if (!st.stream && $('intro').hidden) startCamera(); };

document.querySelectorAll('.verNo').forEach(e => { e.textContent = VERSION; });
fillLangSelects();
applyLang();
renderAuto();
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(() => {});
  // yeni sürüm gelince sayfayı bir kez yenile
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloaded && navigator.serviceWorker.controller) { reloaded = true; location.reload(); } });
}
}
