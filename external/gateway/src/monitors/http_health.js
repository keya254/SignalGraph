export async function checkHttpHealth(monitor) {
  const url = monitor.url;
  const timeoutMs = Number(monitor.timeoutMs || 5000);
  const expectedStatus = Number(monitor.expectedStatus || 200);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();
  try {
    const res = await fetch(url, { method: 'GET', signal: controller.signal, redirect: 'follow' });
    const latencyMs = Date.now() - started;
    const ok = res.status === expectedStatus;
    return {
      ok,
      status: ok ? 'recovered' : 'open',
      severity: ok ? 'low' : 'critical',
      summary: ok
        ? `Health OK (${res.status}, ${latencyMs}ms)`
        : `Health check failed: status ${res.status} (expected ${expectedStatus}), ${latencyMs}ms`,
      evidence: { url, observedStatus: res.status, expectedStatus, latencyMs },
    };
  } catch (e) {
    const latencyMs = Date.now() - started;
    return {
      ok: false,
      status: 'open',
      severity: 'critical',
      summary: `Health check error: ${String(e && e.name === 'AbortError' ? 'timeout' : e.message || e)}`,
      evidence: { url, error: String(e), latencyMs },
    };
  } finally {
    clearTimeout(timer);
  }
}
