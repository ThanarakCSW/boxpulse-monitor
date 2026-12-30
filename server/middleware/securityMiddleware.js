'use strict';

const crypto = require('node:crypto');
const https = require('node:https');

const JWKS_TTL_MS = 10 * 60 * 1000;
const jwksCache = new Map();

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function normalizeIp(rawIp) {
  if (!rawIp) return '';
  let ip = String(rawIp).trim();
  const zoneIdx = ip.indexOf('%');
  if (zoneIdx !== -1) ip = ip.slice(0, zoneIdx);
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);
  return ip;
}

function isAllowedPrivateOrTailscaleIp(rawIp) {
  const ip = normalizeIp(rawIp);
  if (!ip) return false;

  // IPv4 checks
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (v4) {
    const [a, b, c, d] = v4.slice(1).map((n) => Number.parseInt(n, 10));
    if ([a, b, c, d].some((octet) => octet < 0 || octet > 255)) return false;
    if (a === 127) return true; // Loopback 127.0.0.0/8
    if (a === 10) return true; // LAN 10.0.0.0/8
    if (a === 172 && b >= 16 && b <= 31) return true; // LAN 172.16.0.0/12
    if (a === 192 && b === 168) return true; // LAN 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // Tailscale / CGNAT 100.64.0.0/10
    return false;
  }

  // IPv6 checks
  const lower = ip.toLowerCase();
  if (lower === '::1') return true; // Loopback
  if (lower.startsWith('fd') || lower.startsWith('fc')) return true; // ULA fc00::/7 (includes Tailscale fd7a:115c:a1e0::/48)
  if (/^fe[89ab][0-9a-f]:/.test(lower)) return true; // Link-local fe80::/10
  return false;
}

function verifyBasicAuth(req, config) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Basic ')) return false;
  let decoded = '';
  try {
    decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
  } catch {
    return false;
  }
  const sep = decoded.indexOf(':');
  if (sep < 0) return false;
  const user = decoded.slice(0, sep);
  const pass = decoded.slice(sep + 1);
  return safeEqual(user, config.authUser) && safeEqual(pass, config.authPass);
}

function base64UrlToBuffer(str) {
  const pad = '='.repeat((4 - (str.length % 4)) % 4);
  return Buffer.from(str.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64');
}

function fetchJwks(teamDomain) {
  const cached = jwksCache.get(teamDomain);
  if (cached && Date.now() - cached.fetchedAt < JWKS_TTL_MS) {
    return Promise.resolve(cached.keys);
  }
  const url = `https://${teamDomain}.cloudflareaccess.com/cdn-cgi/access/certs`;
  return new Promise((resolve, reject) => {
    const request = https.get(url, { timeout: 4000 }, (res) => {
      if (res.statusCode !== 200) {
        reject(new Error(`Failed to fetch Cloudflare Access certs: HTTP ${res.statusCode}`));
        res.resume();
        return;
      }
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        try {
          const parsed = JSON.parse(body);
          const keys = Array.isArray(parsed.keys) ? parsed.keys : [];
          jwksCache.set(teamDomain, { keys, fetchedAt: Date.now() });
          resolve(keys);
        } catch (err) {
          reject(err);
        }
      });
    });
    request.on('error', reject);
    request.on('timeout', () => request.destroy(new Error('Cloudflare Access cert fetch timeout')));
  });
}

async function verifyCloudflareAccess(req, config, jwksFetcher = fetchJwks) {
  if (!config.requireCfAccess) return { ok: true };

  const token = req.headers['cf-access-jwt-assertion'];
  if (!token || typeof token !== 'string') {
    return { ok: false, reason: 'Missing Cf-Access-Jwt-Assertion header' };
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    return { ok: false, reason: 'Malformed Cloudflare Access JWT' };
  }

  let header;
  let payload;
  try {
    header = JSON.parse(base64UrlToBuffer(parts[0]).toString('utf8'));
    payload = JSON.parse(base64UrlToBuffer(parts[1]).toString('utf8'));
  } catch {
    return { ok: false, reason: 'Invalid Cloudflare Access JWT encoding' };
  }

  if (header.alg !== 'RS256' || !header.kid) {
    return { ok: false, reason: 'Unsupported Cloudflare Access JWT algorithm' };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    return { ok: false, reason: 'Expired Cloudflare Access JWT' };
  }

  const audList = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!audList.includes(config.cfAud)) {
    return { ok: false, reason: 'Invalid Cloudflare Access audience' };
  }

  let keys;
  try {
    keys = await jwksFetcher(config.cfTeam);
  } catch (err) {
    return { ok: false, reason: err.message };
  }

  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    return { ok: false, reason: 'Unknown Cloudflare Access signing key' };
  }

  try {
    const publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
    const signingInput = Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8');
    const signature = base64UrlToBuffer(parts[2]);
    const verified = crypto.verify('RSA-SHA256', signingInput, publicKey, signature);
    return verified ? { ok: true, email: payload.email || '' } : { ok: false, reason: 'Invalid JWT signature' };
  } catch {
    return { ok: false, reason: 'JWT verification error' };
  }
}

async function authorizeRequest(req, res, config, options = {}) {
  const remoteIp = normalizeIp(req.socket && req.socket.remoteAddress);

  if (config.allowOnlyPrivate && !isAllowedPrivateOrTailscaleIp(remoteIp)) {
    res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'Forbidden: BoxPulse is restricted to Tailscale and LAN only.' }));
    return false;
  }

  if (config.requireCfAccess) {
    const cfResult = await verifyCloudflareAccess(req, config, options.jwksFetcher);
    if (!cfResult.ok) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: `Cloudflare Access denied: ${cfResult.reason}` }));
      return false;
    }
  }

  if (!verifyBasicAuth(req, config)) {
    res.writeHead(401, {
      'WWW-Authenticate': 'Basic realm="BoxPulse Monitor"',
      'Content-Type': 'application/json; charset=utf-8',
    });
    res.end(JSON.stringify({ error: 'Unauthorized: Basic Auth required.' }));
    return false;
  }

  return true;
}

module.exports = {
  normalizeIp,
  isAllowedPrivateOrTailscaleIp,
  verifyBasicAuth,
  verifyCloudflareAccess,
  authorizeRequest,
};
