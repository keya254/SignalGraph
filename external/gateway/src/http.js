import { assertSafeRedirect, assertSafeUrl } from './urlGuard.js';

const DEFAULT_TIMEOUT_MS = 5000;
const DEFAULT_MAX_BYTES = 256 * 1024;

async function cancelBody(res) {
  try {
    if (res && res.body && typeof res.body.cancel === 'function') await res.body.cancel();
  } catch {
    // ignore
  }
}

async function readLimited(body, maxBytes) {
  if (!body) return '';
  const reader = body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      try {
        await reader.cancel();
      } catch {
        // ignore
      }
      throw new Error(`response_too_large:${total}>${maxBytes}`);
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks).toString('utf8');
}

export { readLimited as readLimitedBody };

// Fetch with SSRF guard, manual redirect validation, timeout and response-size cap.
// `redirect: 'error'` fails on a redirect; `redirect: 'return'` returns the 3xx.
export async function fetchLimited(rawUrl, monitor = {}, options = {}) {
  const timeoutMs = options.timeoutMs ?? monitor.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? monitor.maxResponseBytes ?? DEFAULT_MAX_BYTES;
  const followRedirects = options.followRedirects ?? monitor.followRedirects ?? false;
  const maxRedirects = options.maxRedirects ?? monitor.maxRedirects ?? 0;
  const redirectMode = options.redirect || 'error';
  const method = options.method || 'GET';

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let current = assertSafeUrl(rawUrl, monitor).toString();
  let redirects = 0;

  try {
    while (true) {
      let res;
      try {
        res = await fetch(current, {
          method,
          headers: options.headers,
          redirect: 'manual',
          signal: controller.signal,
        });
      } catch (e) {
        if (controller.signal.aborted) throw new Error('timeout');
        throw e;
      }

      const headers = Object.fromEntries(res.headers.entries());
      const location = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && location) {
        if (followRedirects && redirects < maxRedirects) {
          current = assertSafeRedirect(current, location, monitor).toString();
          redirects += 1;
          await cancelBody(res);
          continue;
        }
        if (redirectMode === 'return') {
          await cancelBody(res);
          return { status: res.status, ok: res.ok, headers, url: current, body: null, redirects };
        }
        await cancelBody(res);
        throw new Error(`redirect_not_allowed:${res.status}`);
      }

      if (!options.readBody) {
        await cancelBody(res);
        return { status: res.status, ok: res.ok, headers, url: current, body: null, redirects };
      }

      const body = await readLimited(res.body, maxBytes);
      return { status: res.status, ok: res.ok, headers, url: current, body, redirects };
    }
  } finally {
    clearTimeout(timer);
  }
}
