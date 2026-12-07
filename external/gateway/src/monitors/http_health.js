import { fetchLimited } from '../http.js';

export async function checkHttpHealth(monitor) {
  const expectedStatus = Number(monitor.expectedStatus ?? 200);
  const started = Date.now();
  try {
    const res = await fetchLimited(monitor.url, monitor, { method: 'GET', readBody: false });
    const latencyMs = Date.now() - started;
    const ok = res.status === expectedStatus;
    return {
      ok,
      status: ok ? 'recovered' : 'open',
      severity: ok ? 'low' : 'critical',
      summary: ok
        ? `Health OK (${res.status}, ${latencyMs}ms)`
        : `Health check failed: status ${res.status} (expected ${expectedStatus}), ${latencyMs}ms`,
      evidence: {
        url: res.url,
        observedStatus: res.status,
        expectedStatus,
        latencyMs,
        redirects: res.redirects,
      },
    };
  } catch (e) {
    const latencyMs = Date.now() - started;
    return {
      ok: false,
      status: 'open',
      severity: 'critical',
      summary: `Health check error: ${String((e && e.message) || e)}`,
      evidence: { url: monitor.url, error: String((e && e.message) || e).slice(0, 300), latencyMs },
    };
  }
}
