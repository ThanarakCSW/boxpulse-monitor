'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { URL } = require('node:url');

const { authorizeRequest } = require('../middleware/securityMiddleware');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(payload));
}

function serveStaticFile(res, distDir, reqPath) {
  const safeRel = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
  const resolved = path.resolve(distDir, safeRel);
  if (!resolved.startsWith(path.resolve(distDir))) {
    sendJson(res, 403, { error: 'Forbidden' });
    return true;
  }

  let target = resolved;
  if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    const fallback = path.join(distDir, 'index.html');
    if (!fs.existsSync(fallback)) return false;
    target = fallback;
  }

  const ext = path.extname(target).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const isAsset = target.includes(`${path.sep}assets${path.sep}`);

  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': isAsset ? 'public, max-age=2592000, immutable' : 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
  });
  fs.createReadStream(target).pipe(res);
  return true;
}

function createBoxPulseServer({ config, service, distDir, securityOptions = {} }) {
  return http.createServer(async (req, res) => {
    const authorized = await authorizeRequest(req, res, config, securityOptions);
    if (!authorized) return;

    const reqUrl = new URL(req.url || '/', 'http://localhost');

    if (req.method === 'GET' && reqUrl.pathname === '/api/v1/health') {
      sendJson(res, 200, {
        ok: true,
        app: 'BoxPulse',
        networkPolicy: config.allowOnlyPrivate ? 'tailscale-lan-only' : 'custom',
        cfAccessEnabled: config.requireCfAccess,
      });
      return;
    }

    if (req.method === 'GET' && reqUrl.pathname === '/api/v1/overview') {
      try {
        const overview = await service.getOverview();
        sendJson(res, 200, overview);
      } catch (err) {
        sendJson(res, 500, { error: err.message || 'Failed to collect metrics' });
      }
      return;
    }

    if (req.method === 'GET' && reqUrl.pathname === '/api/v1/packages') {
      try {
        const forceRefresh = reqUrl.searchParams.get('refresh') === '1';
        const pkgs = await service.getPackages(forceRefresh);
        sendJson(res, 200, pkgs);
      } catch (err) {
        sendJson(res, 500, { error: err.message || 'Failed to collect packages' });
      }
      return;
    }

    if (req.method === 'GET' && !reqUrl.pathname.startsWith('/api/')) {
      if (serveStaticFile(res, distDir, reqUrl.pathname)) return;
    }

    sendJson(res, 404, { error: 'Not Found' });
  });
}

module.exports = { createBoxPulseServer };
