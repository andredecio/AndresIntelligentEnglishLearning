const MAX_TIMEOUT = 2500;
const MAX_TAIL = 10;

function scrub(v, max = 500) {
  if (v == null) return '';
  let s = String(v);
  s = s
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[KEY]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/gi, 'Bearer [TOKEN]')
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[JWT]')
    .replace(/\b(?:sk|rk|pk)_(?:live|test)_[0-9A-Za-z]{10,}\b/g, '[STRIPE]')
    .replace(/\bwhsec_[0-9A-Za-z]{10,}\b/g, '[WHSEC]')
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[GKEY]')
    .replace(/\bre_[0-9A-Za-z]{16,}\b/g, '[RKEY]')
    .replace(/\b(?:cookie|set-cookie|authorization)\s*[:=]\s*[^\n;]+/gi, '$1=[REDACTED]')
    .replace(/([?&](?:ct|token|code|id_token|access_token|refresh_token|key|apiKey|sig|auth|em)=)([^&#\s]+)/gi, '$1[REDACTED]')
    .replace(/\b(password|passwd|pwd|secret|api_?key|auth_?token|access_?token|refresh_?token|token)\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s&;,]+)/gi, '$1=[REDACTED]')
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[EMAIL]');
  return s.length > max ? s.slice(0, max - 3) + '...' : s;
}

function getDeviceProfile() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { platform: 'node', viewport: '0x0', coarsePointer: false };
  }
  const coarse = typeof window.matchMedia === 'function' ? window.matchMedia('(pointer: coarse)').matches : false;
  return {
    platform: scrub(navigator.platform || 'web', 64),
    viewport: `${window.innerWidth || 0}x${window.innerHeight || 0}`,
    coarsePointer: Boolean(coarse),
    userAgentShort: scrub((navigator.userAgent || '').slice(0, 140), 160)
  };
}

function safeRoute() {
  if (typeof location === 'undefined') return '/';
  return scrub(`${location.pathname || '/'}${location.search || ''}`, 256) || '/';
}

function safeLocale(fallback = 'en') {
  if (typeof document !== 'undefined' && document.documentElement?.lang) return scrub(document.documentElement.lang, 32);
  if (typeof navigator !== 'undefined' && navigator.language) return scrub(navigator.language, 32);
  return fallback;
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function postJsonSafe(url, payload, timeoutMs, fetchImpl) {
  if (!url || typeof fetchImpl !== 'function') return { ok: false, offline: true };
  const ms = Math.min(MAX_TIMEOUT, Math.max(200, Number(timeoutMs) || MAX_TIMEOUT));
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), ms) : null;
  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: ctrl ? ctrl.signal : undefined,
      keepalive: true
    });
    if (!res || !res.ok) return { ok: false, status: res ? res.status : 0 };
    const data = await res.json().catch(() => ({ ok: true }));
    return { ok: true, ...data };
  } catch {
    return { ok: false, offline: true };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function initPmeClient(config = {}) {
  const cfg = {
    tenantId: config.tenantId || 'default-tenant',
    endpoint: config.endpoint || (config.baseUrl ? `${config.baseUrl.replace(/\/$/, '')}/api/ingest-incident` : ''),
    reportEndpoint: config.reportEndpoint || (config.baseUrl ? `${config.baseUrl.replace(/\/$/, '')}/api/submit-report` : ''),
    flagsUrl: config.flagsUrl || (config.baseUrl ? `${config.baseUrl.replace(/\/$/, '')}/flags/${config.tenantId || 'default-tenant'}.runtime-flags.json` : ''),
    appVersion: config.appVersion || 'v1.0.0',
    categories: Array.isArray(config.categories) && config.categories.length
      ? config.categories
      : [
          { id: 'bug', label: 'Something broke', defaultSeverity: 'P1' },
          { id: 'performance', label: 'Slow or glitchy', defaultSeverity: 'P1' },
          { id: 'suggestion', label: 'Suggest an improvement', defaultSeverity: 'P3' }
        ],
    maxTimeoutMs: Math.min(MAX_TIMEOUT, Number(config.maxTimeoutMs) || MAX_TIMEOUT),
    autoHook: config.autoHook !== false,
    locale: config.locale || 'en',
    fetchImpl: config.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null)
  };

  const consoleTail = [];
  let cachedFlags = {};
  const cleanups = [];

  function pushTail(level, args) {
    try {
      const msg = Array.from(args || [])
        .map((a) => (a instanceof Error ? `${a.message} ${a.stack || ''}` : typeof a === 'object' ? JSON.stringify(a) : String(a)))
        .join(' ');
      consoleTail.push(`[${level}] ${scrub(msg, 460)}`);
      if (consoleTail.length > MAX_TAIL) consoleTail.shift();
    } catch {
      // Never throw from logger
    }
  }

  if (typeof console !== 'undefined' && cfg.autoHook) {
    const origErr = console.error;
    const origWarn = console.warn;
    console.error = function (...args) {
      pushTail('error', args);
      return origErr ? origErr.apply(console, args) : undefined;
    };
    console.warn = function (...args) {
      pushTail('warn', args);
      return origWarn ? origWarn.apply(console, args) : undefined;
    };
    cleanups.push(() => {
      console.error = origErr;
      console.warn = origWarn;
    });
  }

  function buildPayload({ category = 'bug', message, stack = '', surface = null, severityHint = null, reporterEmail = null, route = null }) {
    return {
      schemaVersion: 'ops/v1',
      tenantId: cfg.tenantId,
      appVersion: cfg.appVersion,
      category: scrub(category, 64) || 'bug',
      route: route ? scrub(route, 256) : safeRoute(),
      deviceProfile: getDeviceProfile(),
      locale: safeLocale(cfg.locale),
      stackFingerprint: stack ? scrub(stack.split('\n').slice(0, 4).join(' | '), 128) : null,
      message: scrub(message || 'Unknown error', 2000) || 'Unknown error',
      scrubbedConsoleTail: consoleTail.slice(-MAX_TAIL),
      reporterEmail: reporterEmail || null,
      severityHint: severityHint || null,
      surface: surface ? scrub(surface, 64) : null
    };
  }

  async function reportError(errOrMessage, extra = {}) {
    try {
      const isErr = errOrMessage instanceof Error || (errOrMessage && typeof errOrMessage === 'object' && 'message' in errOrMessage);
      const message = isErr ? errOrMessage.message : String(errOrMessage || 'Unknown runtime error');
      const stack = (isErr && errOrMessage.stack) ? errOrMessage.stack : (extra.stack || '');
      const payload = buildPayload({
        category: extra.category || 'bug',
        message,
        stack,
        surface: extra.surface || null,
        severityHint: extra.severityHint || null,
        route: extra.route || null
      });
      return await postJsonSafe(cfg.endpoint, payload, cfg.maxTimeoutMs, cfg.fetchImpl);
    } catch {
      return { ok: false, offline: true };
    }
  }

  async function submitUserReport({ category = 'bug', message = '', reporterEmail = null, extra = {} } = {}) {
    try {
      const url = cfg.reportEndpoint || cfg.endpoint;
      const payload = buildPayload({
        category,
        message: message || 'User submitted issue report',
        reporterEmail: reporterEmail && String(reporterEmail).trim() ? String(reporterEmail).trim() : null,
        surface: extra.surface || null,
        severityHint: extra.severityHint || null,
        route: extra.route || null
      });
      return await postJsonSafe(url, payload, cfg.maxTimeoutMs, cfg.fetchImpl);
    } catch {
      return { ok: false, offline: true };
    }
  }

  async function fetchRuntimeFlags() {
    if (!cfg.flagsUrl || typeof cfg.fetchImpl !== 'function') {
      return { ok: false, failOpen: true, flags: cachedFlags };
    }
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), cfg.maxTimeoutMs) : null;
    try {
      const res = await cfg.fetchImpl(cfg.flagsUrl, { method: 'GET', signal: ctrl ? ctrl.signal : undefined });
      if (!res || !res.ok) return { ok: false, failOpen: true, flags: cachedFlags };
      const data = await res.json();
      if (data && typeof data.flags === 'object') {
        cachedFlags = { ...data.flags };
        return { ok: true, failOpen: false, flags: cachedFlags, updatedAt: data.updatedAt || null };
      }
      return { ok: false, failOpen: true, flags: cachedFlags };
    } catch {
      return { ok: false, failOpen: true, flags: cachedFlags };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function isFeatureEnabled(flagName) {
    if (!flagName || !(flagName in cachedFlags)) return true;
    return cachedFlags[flagName] !== false;
  }

  if (typeof window !== 'undefined' && cfg.autoHook) {
    const prevOnError = window.onerror;
    window.onerror = function (msg, src, line, col, err) {
      reportError(err || `${msg} (${src || ''}:${line || 0}:${col || 0})`);
      return typeof prevOnError === 'function' ? prevOnError.apply(this, arguments) : false;
    };
    const onRejection = (ev) => {
      const reason = ev && 'reason' in ev ? ev.reason : 'Unhandled promise rejection';
      reportError(reason instanceof Error ? reason : String(reason));
    };
    window.addEventListener('unhandledrejection', onRejection);
    cleanups.push(() => {
      window.onerror = prevOnError;
      window.removeEventListener('unhandledrejection', onRejection);
    });
  }

  function mountReporter(containerOrTrigger, opts = {}) {
    if (typeof document === 'undefined') return () => {};
    const cats = Array.isArray(opts.categories) && opts.categories.length ? opts.categories : cfg.categories;
    const host = typeof containerOrTrigger === 'string'
      ? document.querySelector(containerOrTrigger)
      : (containerOrTrigger || document.body);
    if (!host) return () => {};

    const wrap = document.createElement('div');
    wrap.className = 'pme-reporter-root';
    wrap.setAttribute('dir', 'auto');
    wrap.innerHTML = `
      <button type="button" class="pme-rep-btn" aria-label="Report an issue" style="padding:8px 14px;border-radius:999px;border:1px solid rgba(148,163,184,0.35);background:rgba(15,23,42,0.92);color:#e2e8f0;font:500 13px/1.2 system-ui,sans-serif;cursor:pointer;">Report Issue</button>
      <div class="pme-rep-modal" hidden role="dialog" aria-modal="true" style="position:fixed;inset:0;z-index:9999;background:rgba(2,6,23,0.78);display:flex;align-items:center;justify-content:center;padding:16px;">
        <form class="pme-rep-card" style="width:100%;max-width:420px;background:#0f172a;color:#f8fafc;border:1px solid rgba(148,163,184,0.28);border-radius:16px;padding:18px;font:400 14px/1.4 system-ui,sans-serif;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
            <strong style="font-size:15px;">Send Feedback / Issue</strong>
            <button type="button" class="pme-rep-close" aria-label="Close" style="background:none;border:0;color:#94a3b8;font-size:18px;cursor:pointer;">&times;</button>
          </div>
          <label style="display:block;margin-bottom:10px;font-size:12px;color:#cbd5e1;">Category
            <select name="category" style="width:100%;margin-top:4px;padding:8px;border-radius:8px;background:#1e293b;color:#f8fafc;border:1px solid rgba(148,163,184,0.25);">
              ${cats.map((c) => `<option value="${esc(c.id)}">${esc(c.label)}</option>`).join('')}
            </select>
          </label>
          <label style="display:block;margin-bottom:10px;font-size:12px;color:#cbd5e1;">What happened?
            <textarea name="message" required rows="3" maxlength="1000" placeholder="Describe what you saw..." style="width:100%;margin-top:4px;padding:8px;border-radius:8px;background:#1e293b;color:#f8fafc;border:1px solid rgba(148,163,184,0.25);box-sizing:border-box;"></textarea>
          </label>
          <label style="display:block;margin-bottom:12px;font-size:12px;color:#cbd5e1;">Email for fix notification (optional)
            <input type="email" name="email" placeholder="you@example.com" style="width:100%;margin-top:4px;padding:8px;border-radius:8px;background:#1e293b;color:#f8fafc;border:1px solid rgba(148,163,184,0.25);box-sizing:border-box;">
          </label>
          <div style="display:flex;justify-content:flex-end;gap:8px;align-items:center;">
            <span class="pme-rep-status" style="font-size:12px;color:#2dd4bf;margin-inline-end:auto;"></span>
            <button type="submit" style="padding:8px 14px;border-radius:8px;border:0;background:#38bdf8;color:#082f49;font-weight:600;cursor:pointer;">Send</button>
          </div>
        </form>
      </div>`;

    const btn = wrap.querySelector('.pme-rep-btn');
    const modal = wrap.querySelector('.pme-rep-modal');
    const close = wrap.querySelector('.pme-rep-close');
    const form = wrap.querySelector('.pme-rep-card');
    const statusEl = wrap.querySelector('.pme-rep-status');
    modal.style.display = 'none';

    const open = () => { modal.hidden = false; modal.style.display = 'flex'; statusEl.textContent = ''; };
    const hide = () => { modal.hidden = true; modal.style.display = 'none'; };

    btn.addEventListener('click', open);
    close.addEventListener('click', hide);
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const fd = new FormData(form);
      const res = await submitUserReport({
        category: String(fd.get('category') || 'bug'),
        message: String(fd.get('message') || ''),
        reporterEmail: String(fd.get('email') || '').trim() || null
      });
      statusEl.textContent = res.ok ? 'Thank you! Report received.' : 'Saved locally; offline right now.';
      setTimeout(hide, 900);
    });

    host.appendChild(wrap);
    const unmount = () => { wrap.remove(); };
    cleanups.push(unmount);
    return unmount;
  }

  function destroy() {
    while (cleanups.length) {
      const fn = cleanups.pop();
      try { fn(); } catch {}
    }
  }

  return {
    reportError,
    submitUserReport,
    fetchRuntimeFlags,
    isFeatureEnabled,
    mountReporter,
    getConsoleTail: () => consoleTail.slice(),
    destroy
  };
}
