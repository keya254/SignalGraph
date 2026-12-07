import { fetchLimited } from '../http.js';

function parseSemver(v) {
  const m = String(v).trim().replace(/^[^0-9]*/, '').match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!m) return null;
  return { major: +m[1], minor: +m[2], patch: +m[3], raw: `${+m[1]}.${+m[2]}.${+m[3]}` };
}

function cmp(a, b) {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  return a.patch - b.patch;
}

async function fetchJson(url, guard, maxRedirects = 2) {
  const res = await fetchLimited(url, guard, { readBody: true, followRedirects: true, maxRedirects });
  if (res.status < 200 || res.status >= 300) throw new Error(`http_${res.status}`);
  try {
    return JSON.parse(res.body);
  } catch {
    throw new Error('invalid_json');
  }
}

async function fetchLatest(pkg, monitor) {
  // Only allow the npm registry host, regardless of operator allowlists.
  const guard = {
    allowPrivateNetwork: false,
    allowHosts: ['registry.npmjs.org'],
    timeoutMs: monitor.timeoutMs,
    maxResponseBytes: monitor.maxResponseBytes,
    followRedirects: true,
    maxRedirects: 2,
  };
  const json = await fetchJson(`https://registry.npmjs.org/${encodeURIComponent(pkg)}/latest`, guard);
  return String((json && json.version) || '');
}

async function loadManifest(monitor) {
  if (monitor.manifest && typeof monitor.manifest === 'object') return monitor.manifest;
  if (monitor.manifestUrl) {
    const json = await fetchJson(monitor.manifestUrl, monitor);
    if (!json || typeof json !== 'object') throw new Error('invalid_manifest');
    return json;
  }
  return null;
}

// monitor.packages: { "express": "4.18.0" } or { "express": "latest" }
// Optionally monitor.manifestUrl points to a package.json to read dependencies from.
export async function checkDependencyVersions(monitor) {
  const wanted = { ...(monitor.packages || {}) };
  const manifest = await loadManifest(monitor);
  if (manifest && monitor.trackManifestDependencies) {
    const deps = { ...(manifest.dependencies || {}), ...(manifest.devDependencies || {}) };
    for (const [k, v] of Object.entries(deps)) {
      if (!(k in wanted)) wanted[k] = String(v);
    }
  }

  const findings = [];
  for (const [pkg, declared] of Object.entries(wanted)) {
    try {
      const latest = await fetchLatest(pkg, monitor);
      const latestV = parseSemver(latest);
      const declaredV = parseSemver(declared);
      if (!latestV) continue;
      // "latest" means track latest only (no drift finding, but record evidence).
      if (String(declared).trim() === 'latest') {
        findings.push({ pkg, declared, latest, drift: 'tracked' });
        continue;
      }
      if (!declaredV) {
        findings.push({ pkg, declared, latest, drift: 'unknown' });
        continue;
      }
      if (cmp(declaredV, latestV) < 0) {
        const major = latestV.major > declaredV.major;
        findings.push({
          pkg,
          declared: declaredV.raw,
          latest: latestV.raw,
          drift: major ? 'major' : 'minor_or_patch',
        });
      }
    } catch (e) {
      findings.push({ pkg, declared, error: String((e && e.message) || e).slice(0, 200) });
    }
  }

  const drifts = findings.filter((f) => f.drift === 'major' || f.drift === 'minor_or_patch');
  const major = drifts.some((f) => f.drift === 'major');
  const ok = drifts.length === 0;
  return {
    ok,
    status: ok ? 'recovered' : 'open',
    severity: ok ? 'low' : major ? 'high' : 'medium',
    summary: ok
      ? `Dependencies up to date (${Object.keys(wanted).length} checked)`
      : `Dependency drift: ${drifts
          .map((d) => `${d.pkg} ${d.declared}->${d.latest} (${d.drift})`)
          .join(', ')}`,
    evidence: { checked: Object.keys(wanted).length, drifts, findings },
  };
}
