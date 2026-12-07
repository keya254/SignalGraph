import { fetchLimited } from '../http.js';
import { resolveSameOrigin } from '../urlGuard.js';

function originOf(raw) {
  try {
    return new URL(raw).origin;
  } catch {
    return '';
  }
}

// Simple, defensive hygiene scan (not a pentest). Emits findings as signals.
export async function checkSecurityScan(monitor) {
  const requiredHeaders = (
    monitor.requiredHeaders || [
      'strict-transport-security',
      'content-security-policy',
      'x-content-type-options',
      'x-frame-options',
      'referrer-policy',
    ]
  ).map((h) => h.toLowerCase());

  const findings = [];
  let observedStatus = null;
  let headers = {};
  try {
    const res = await fetchLimited(monitor.url, monitor, { method: 'GET', readBody: false, redirect: 'return' });
    headers = res.headers || {};
    observedStatus = res.status;

    const u = new URL(res.url);
    if (u.protocol !== 'https:') {
      findings.push({ type: 'no_https', severity: 'high', detail: `URL uses ${u.protocol}` });
    }
    if (res.status >= 300 && res.status < 400) {
      findings.push({ type: 'redirect', severity: 'low', status: res.status });
    }
    for (const h of requiredHeaders) {
      if (!headers[h]) findings.push({ type: 'missing_header', severity: 'medium', header: h });
    }
    const sc = headers['set-cookie'] || '';
    if (sc && (!/;\s*secure/i.test(sc) || !/;\s*httponly/i.test(sc))) {
      findings.push({ type: 'cookie_flags', severity: 'medium', detail: 'Set-Cookie missing Secure/HttpOnly' });
    }
    const xpw = headers['x-powered-by'];
    if (xpw) {
      findings.push({
        type: 'server_fingerprint',
        severity: 'low',
        detail: `x-powered-by: ${String(xpw).slice(0, 100)}`,
      });
    }

    // Optional: flag exposed common paths (only if explicitly configured).
    const exposedPaths = monitor.exposedPaths || [];
    for (const p of exposedPaths) {
      try {
        const target = resolveSameOrigin(monitor.url, p, monitor).toString();
        const r = await fetchLimited(target, monitor, { method: 'GET', readBody: false, redirect: 'return' });
        if (r.status === 200) {
          findings.push({ type: 'exposed_path', severity: 'high', path: p, status: r.status });
        }
      } catch {
        // ignore probe errors for optional paths
      }
    }
  } catch (e) {
    return {
      ok: false,
      status: 'open',
      severity: 'high',
      summary: `Security scan error: ${String((e && e.message) || e)}`,
      evidence: {
        url: originOf(monitor.url),
        error: String((e && e.message) || e).slice(0, 300),
      },
    };
  }

  const ok = findings.length === 0;
  const maxSev = findings.some((f) => f.severity === 'high' || f.severity === 'critical')
    ? 'high'
    : findings.some((f) => f.severity === 'medium')
      ? 'medium'
      : 'low';
  return {
    ok,
    status: ok ? 'recovered' : 'open',
    severity: ok ? 'low' : maxSev,
    summary: ok
      ? `Security scan clean (${originOf(monitor.url)})`
      : `Security findings (${findings.length}): ${findings
          .map((f) => f.type + (f.header ? ':' + f.header : '') + (f.path ? ':' + f.path : ''))
          .join(', ')}`,
    // Header values are intentionally not stored; only presence/findings leave the gateway.
    evidence: {
      url: originOf(monitor.url),
      findings,
      observedStatus,
      checkedHeaders: requiredHeaders,
      headersPresent: requiredHeaders.filter((h) => Boolean(headers[h])),
    },
  };
}
