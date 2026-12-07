import { isIP } from 'node:net';

// SSRF guard for every outbound monitor fetch. Blocks non-HTTP schemes, embedded
// credentials, link-local/cloud-metadata endpoints and (unless explicitly opted in)
// private networks. Host allowlists can further restrict destinations.

const V4_BLOCKS = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
];

const METADATA_HOSTS = new Set(['metadata.google.internal', 'metadata.google', 'instance-data']);
const METADATA_IPS = new Set(['169.254.169.254', 'fd00:ec2::254']);

function ipv4ToInt(ip) {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    value = (value << 8) + n;
  }
  return value >>> 0;
}

export function isPrivateIpv4(ip) {
  const value = ipv4ToInt(ip);
  if (value === null) return false;
  return V4_BLOCKS.some(([block, bits]) => {
    const base = ipv4ToInt(block);
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    return (value & mask) === (base & mask);
  });
}

export function isPrivateIpv6(ip) {
  const text = ip.toLowerCase();
  if (text === '::' || text === '::1') return true;
  if (text.startsWith('::ffff:')) {
    const mapped = text.slice('::ffff:'.length);
    return isIP(mapped) === 4 && isPrivateIpv4(mapped);
  }
  // Unique-local (fc00::/7), link-local (fe80::/10), multicast (ff00::/8).
  return /^f[cd]/.test(text) || /^fe[89ab]/.test(text) || /^ff/.test(text);
}

export function hostMatchesAllowlist(hostname, allowHosts) {
  if (!allowHosts || allowHosts.length === 0) return true;
  const host = hostname.toLowerCase().replace(/\.$/, '');
  return allowHosts.some((rule) => {
    const value = rule.toLowerCase().replace(/\.$/, '');
    if (value.startsWith('*.')) {
      const suffix = value.slice(1);
      return host === value.slice(2) || host.endsWith(suffix);
    }
    return host === value;
  });
}

function isBlockedHostname(hostname) {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (host === 'localhost' || host.endsWith('.localhost')) return true;
  if (METADATA_HOSTS.has(host)) return true;
  return false;
}

// Names that commonly resolve to private networks. Not always blocked, but they
// require the explicit private-network opt-in.
function isPrivateHostname(hostname) {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  return host.endsWith('.internal') || host.endsWith('.local') || host.endsWith('.lan');
}

export function isPrivateHost(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  const kind = isIP(host);
  if (kind === 4) return isPrivateIpv4(host);
  if (kind === 6) return isPrivateIpv6(host);
  return false;
}

export function assertSafeUrl(raw, monitor = {}) {
  const text = String(raw || '').trim();
  if (!text || text.length > 2048) throw new Error('unsafe_url:length');

  let url;
  try {
    url = new URL(text);
  } catch {
    throw new Error('unsafe_url:invalid');
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`unsafe_url:scheme:${url.protocol}`);
  }
  if (url.username || url.password) throw new Error('unsafe_url:credentials');

  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!hostname) throw new Error('unsafe_url:host_required');

  if (!hostMatchesAllowlist(hostname, monitor.allowHosts)) {
    throw new Error(`unsafe_url:host_not_allowed:${hostname}`);
  }
  if (isBlockedHostname(hostname) || METADATA_IPS.has(hostname)) {
    throw new Error(`unsafe_url:blocked_host:${hostname}`);
  }
  if (!monitor.allowPrivateNetwork && (isPrivateHost(hostname) || isPrivateHostname(hostname))) {
    throw new Error(`unsafe_url:private_network:${hostname}`);
  }
  return url;
}

// Keep exposed-path probes on the configured monitor origin.
export function resolveSameOrigin(baseUrl, path, monitor = {}) {
  const base = new URL(baseUrl);
  const next = new URL(path, base);
  if (next.origin !== base.origin) throw new Error('unsafe_url:cross_origin');
  return assertSafeUrl(next.toString(), monitor);
}

export function assertSafeRedirect(baseUrl, location, monitor = {}) {
  const base = new URL(baseUrl);
  const next = new URL(location, base);
  if (base.protocol === 'https:' && next.protocol === 'http:') {
    throw new Error('unsafe_url:insecure_redirect');
  }
  return assertSafeUrl(next.toString(), monitor);
}
