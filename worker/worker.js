// Kamera Rehber ortak API'si (Cloudflare Worker)
// Gemini API anahtarı GEMINI_KEY adlı gizli değişkende (secret) durur, uygulamaya hiç gitmez.
// Uç noktalar:
//   POST /generate  { model, body }  -> Gemini generateContent
//   GET  /models                      -> kullanılabilir Gemini modelleri
//   GET  /                            -> durum

const GEMINI = 'https://generativelanguage.googleapis.com/v1beta';
const ALLOWED_ORIGINS = ['https://northpixel-tr.github.io', 'http://localhost:8765'];
const MODEL_OK = /^gemini-[\w.-]*flash[\w.-]*$/;   // sadece ucuz/ücretsiz Flash modelleri
const MAX_BODY = 4 * 1024 * 1024;                   // 4 MB
const PER_MIN = 8;                                  // kişi başı dakikada en çok istek

// Ücretsiz katmanda her modelin günlük kotası ayrı (ör. 20 istek). Kota dolunca sıradakine geç.
const CHAIN = ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-flash-lite-latest',
  'gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-flash-latest'];
const exhausted = new Map(); // model -> bu zamana kadar atla (ms)

const hits = new Map(); // ip -> [zamanlar]  (her Worker kopyası için yaklaşık sınır)

function cors(origin) {
  const ok = ALLOWED_ORIGINS.includes(origin);
  return {
    'Access-Control-Allow-Origin': ok ? origin : ALLOWED_ORIGINS[0],
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin'
  };
}
function json(data, status, origin) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...cors(origin) } });
}
const fail = (msg, status, origin) => json({ error: { message: msg, status } }, status, origin);

function limited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter(t => now - t < 60000);
  if (list.length >= PER_MIN) { hits.set(ip, list); return true; }
  list.push(now); hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return false;
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const origin = req.headers.get('Origin') || '';
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });
    if (origin && !ALLOWED_ORIGINS.includes(origin)) return fail('origin not allowed', 403, origin);
    if (!env.GEMINI_KEY) return fail('Ortak anahtar henüz eklenmedi (GEMINI_KEY).', 503, origin);

    if (url.pathname === '/' && req.method === 'GET') return json({ ok: true }, 200, origin);

    if (url.pathname === '/models' && req.method === 'GET') {
      const r = await fetch(`${GEMINI}/models?pageSize=200`, { headers: { 'x-goog-api-key': env.GEMINI_KEY } });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return json(j, r.status, origin);
      j.models = (j.models || []).filter(m => MODEL_OK.test(m.name.replace(/^models\//, '')));
      return json(j, 200, origin);
    }

    if (url.pathname === '/generate' && req.method === 'POST') {
      const ip = req.headers.get('CF-Connecting-IP') || 'x';
      if (limited(ip)) return fail('Too many requests, wait a minute.', 429, origin);
      if (+(req.headers.get('Content-Length') || 0) > MAX_BODY) return fail('too large', 413, origin);
      const text = await req.text();
      if (text.length > MAX_BODY) return fail('too large', 413, origin);
      let p; try { p = JSON.parse(text); } catch { return fail('bad json', 400, origin); }
      const model = String(p.model || '').replace(/^models\//, '');
      if (!MODEL_OK.test(model)) return fail('model not allowed: ' + model, 400, origin);
      const body = p.body || {};
      if (!Array.isArray(body.contents)) return fail('bad body', 400, origin);
      const clean = { contents: body.contents, generationConfig: { ...(body.generationConfig || {}), maxOutputTokens: Math.min(+(body.generationConfig?.maxOutputTokens) || 700, 1000) } };
      if (Array.isArray(body.tools)) clean.tools = body.tools.filter(t => t && t.google_search).slice(0, 1);
      const order = [model, ...CHAIN.filter(m => m !== model)];
      const now = Date.now();
      let last = null, tried = 0;
      for (const m of order) {
        if ((exhausted.get(m) || 0) > now) continue;
        if (++tried > 5) break;
        let r;
        try {
          r = await fetch(`${GEMINI}/models/${encodeURIComponent(m)}:generateContent`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_KEY },
            body: JSON.stringify(clean),
            signal: AbortSignal.timeout(12000)   // takılan modeli bekleme
          });
        } catch (e) { exhausted.set(m, now + 10 * 60e3); last = fail('timeout: ' + m, 504, origin); continue; }
        // arama aracının kotası dolduysa modeli suçlama, uygulama aramasız tekrar dener
        if (r.status === 429 && clean.tools) return new Response(r.body, { status: 429, headers: { 'Content-Type': 'application/json', ...cors(origin) } });
        if (r.status === 429 || r.status === 404 || r.status >= 500) {
          const txt = await r.text();
          if (r.status === 429) {
            // günlük kota ise uzun, dakikalık ise kısa süre atla
            const daily = /per ?day|PerDay/i.test(txt);
            exhausted.set(m, now + (daily ? 3 * 3600e3 : 60e3));
          } else if (r.status === 404) exhausted.set(m, now + 24 * 3600e3);
          last = new Response(txt, { status: r.status, headers: { 'Content-Type': 'application/json', ...cors(origin) } });
          continue;
        }
        return new Response(r.body, { status: r.status, headers: { 'Content-Type': 'application/json', 'X-Model': m, 'Access-Control-Expose-Headers': 'X-Model', ...cors(origin) } });
      }
      return last || fail('All free models are busy, try later.', 429, origin);
    }

    return fail('not found', 404, origin);
  }
};
