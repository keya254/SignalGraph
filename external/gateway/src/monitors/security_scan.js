// Simple, defensive hygiene scan (not a pentest). Emits findings as signals.
export async function checkSecurityScan(monitor) {
  const url = monitor.url;
  const timeoutMs = Number(monitor.timeoutMs || 5000);
  const requiredHeaders = (monitor.requiredHeaders || [
    'strict-transport-security',
    'content-security-policy',
    'x-content-type-options',
    'x-frame-options',
    'referrer-policy',
  ]).map((h) => h.toLowerCase());

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const findings = [];
  let observed = {};
  try {
    const res = await fetch(url, { method: 'GET', signal: controller.signal, redirect: 'manual' });
    const headers = {};
    for (const [k, v] of res.headers.entries()) headers[k.toLowerCase()] = v;
    observed = { status: res.status, headers };

    const u = new URL(url);
    if (u.protocol !== 'https:') {
      findings.push({ type: 'no_https', severity: 'high', detail: `URL uses ${u.protocol}` });
    }
    for (const h of requiredHeaders) {
      if (!headers[h]) findings.push({ type: 'missing_header', severity: 'medium', header: h });
    }
    const sc = headers['set-cookie'] || '';
    if (sc && (!/;\s*secure/i.test(sc) || !/;\s*httponly/i.test(sc))) {
      findings.push({ type: 'cookie_flags', severity: 'medium', detail: 'Set-Cookie missing Secure/HttpOnly' });
    }
    const xpw = headers['x-powered-by'];
    if (xpw) findings.push({ type: 'server_fingerprint', severity: 'low', detail: `x-powered-by: ${xpw}` });

    // Optional: flag exposed common paths (only if explicitly configured).
    const exposedPaths = monitor.exposedPaths || [];
    for (const p of exposedPaths) {
      try {
        const r = await fetch(new URL(p, url).toString(), { method: 'GET', redirect: 'manual' });
        if (r.status === 200) findings.push({ type: 'exposed_path', severity: 'high', path: p, status: r.status });
      } catch {
        // ignore probe errors for optional paths
      }
    }
  } catch (e) {
    return {
      ok: false,
      status: 'open',
      severity: 'high',
      summary: `Security scan error: ${String(e && e.name === 'AbortError' ? 'timeout' : e.message || e)}`,
      evidence: { url, error: String(e) },
    };
  } finally {
    clearTimeout(timer);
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
      ? `Security scan clean (${url})`
      : `Security findings (${findings.length}): ${findings.map((f) => f.type + (f.header ? ':' + f.header : '') + (f.path ? ':' + f.path : '')).join(', ')}`,
    evidence: { url, findings, observedStatus: observed.status, checkedHeaders: requiredHeaders },
  };
}
