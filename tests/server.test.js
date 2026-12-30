'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { loadConfig } = require('../server/config/env');
const {
  isAllowedPrivateOrTailscaleIp,
  verifyCloudflareAccess,
} = require('../server/middleware/securityMiddleware');
const { createMonitorService } = require('../server/services/monitorService');
const { createBoxPulseServer } = require('../server/controllers/monitorController');

function base64Url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function createSignedJwt(payload, privateKey, kid = 'test-kid') {
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid }));
  const body = base64Url(JSON.stringify(payload));
  const signingInput = `${header}.${body}`;
  const sig = crypto.sign('RSA-SHA256', Buffer.from(signingInput, 'utf8'), privateKey);
  return `${signingInput}.${base64Url(sig)}`;
}

async function testIpAllowlist() {
  assert.equal(isAllowedPrivateOrTailscaleIp('127.0.0.1'), true);
  assert.equal(isAllowedPrivateOrTailscaleIp('::1'), true);
  assert.equal(isAllowedPrivateOrTailscaleIp('::ffff:192.168.0.109'), true);
  assert.equal(isAllowedPrivateOrTailscaleIp('192.168.1.50'), true);
  assert.equal(isAllowedPrivateOrTailscaleIp('10.0.0.5'), true);
  assert.equal(isAllowedPrivateOrTailscaleIp('172.16.5.2'), true);
  assert.equal(isAllowedPrivateOrTailscaleIp('100.64.0.1'), true);
  assert.equal(isAllowedPrivateOrTailscaleIp('100.101.202.15'), true);
  assert.equal(isAllowedPrivateOrTailscaleIp('fd7a:115c:a1e0::1234'), true);

  assert.equal(isAllowedPrivateOrTailscaleIp('100.128.0.1'), false);
  assert.equal(isAllowedPrivateOrTailscaleIp('8.8.8.8'), false);
  assert.equal(isAllowedPrivateOrTailscaleIp('172.32.0.1'), false);
  assert.equal(isAllowedPrivateOrTailscaleIp('1.1.1.1'), false);
}

async function testConfigFailClosed() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'boxpulse-cfg-'));
  try {
    fs.writeFileSync(path.join(tmpDir, '.env'), 'BOXPULSE_USER=admin\nBOXPULSE_PASS=CHANGE_ME_STRONG_PASSWORD\n');
    const prevPass = process.env.BOXPULSE_PASS;
    delete process.env.BOXPULSE_PASS;
    assert.throws(() => loadConfig(tmpDir), /BOXPULSE_PASS is required/);
    if (prevPass !== undefined) process.env.BOXPULSE_PASS = prevPass;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function testCloudflareAccessVerification() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = publicKey.export({ format: 'jwk' });
  jwk.kid = 'cf-key-1';
  const jwksFetcher = async () => [jwk];

  const cfg = {
    requireCfAccess: true,
    cfTeam: 'myteam',
    cfAud: 'expected-aud-tag',
  };

  const validToken = createSignedJwt(
    {
      aud: ['expected-aud-tag'],
      email: 'dev@example.com',
      exp: Math.floor(Date.now() / 1000) + 300,
    },
    privateKey,
    'cf-key-1'
  );

  const okRes = await verifyCloudflareAccess(
    { headers: { 'cf-access-jwt-assertion': validToken } },
    cfg,
    jwksFetcher
  );
  assert.equal(okRes.ok, true);
  assert.equal(okRes.email, 'dev@example.com');

  const wrongAudToken = createSignedJwt(
    { aud: ['other-aud'], exp: Math.floor(Date.now() / 1000) + 300 },
    privateKey,
    'cf-key-1'
  );
  const badAudRes = await verifyCloudflareAccess(
    { headers: { 'cf-access-jwt-assertion': wrongAudToken } },
    cfg,
    jwksFetcher
  );
  assert.equal(badAudRes.ok, false);

  const expiredToken = createSignedJwt(
    { aud: ['expected-aud-tag'], exp: Math.floor(Date.now() / 1000) - 10 },
    privateKey,
    'cf-key-1'
  );
  const expRes = await verifyCloudflareAccess(
    { headers: { 'cf-access-jwt-assertion': expiredToken } },
    cfg,
    jwksFetcher
  );
  assert.equal(expRes.ok, false);
}

async function testServiceAndHttpEndpoints() {
  let overviewCalls = 0;
  let packageCalls = 0;

  const mockRepo = {
    readProcStatCpu: () => null, // Simulate Android 10 SELinux restriction
    readCpuFrequencies: () => [1908, 1908, 1908, 1908],
    readLoadAvg: () => [0.42, 0.31, 0.25],
    readMemoryRaw: () => ({
      totalBytes: 2 * 1024 * 1024 * 1024,
      availableBytes: 1024 * 1024 * 1024,
      swapTotalBytes: 0,
      swapFreeBytes: 0,
      source: 'proc-meminfo',
    }),
    readThermalZones: () => [], // Simulate SELinux blocked thermal
    readDfPosix: async () => ({
      ok: true,
      stdout:
        'Filesystem 1024-blocks Used Available Capacity Mounted on\n' +
        '/dev/block/dm-0 5242880 2097152 3145728 40% /data\n',
    }),
    readPm2Json: async () => ({
      ok: true,
      stdout: JSON.stringify([
        { name: 'boxpulse', pid: 1234, pm2_env: { status: 'online', pm_uptime: Date.now() - 5000, restart_time: 0 }, monit: { cpu: 1.2, memory: 33554432 } },
      ]),
    }),
    readProcessesRaw: async () => {
      overviewCalls += 1;
      return {
        format: 'full',
        stdout:
          '  PID %CPU %MEM   RSS     ELAPSED COMMAND         COMMAND\n' +
          ' 1234  4.0  1.5 32768       00:10 node            node server/index.js\n',
      };
    },
    readListeningSockets: async () => 'State Recv-Q Send-Q Local Address:Port Peer Address:Port\nLISTEN 0 128 0.0.0.0:9090 0.0.0.0:*\n',
    readAptPackagesRaw: async () => {
      packageCalls += 1;
      return { ok: true, stdout: 'nodejs\t22.12.0\t45000\nnginx\t1.26.2\t3200\n' };
    },
    readNpmGlobalRaw: async () => ({ ok: true, stdout: '{"dependencies":{"pm2":{"version":"5.4.3"}}}' }),
    readLocalBinaries: () => [{ name: 'tailscale', sizeBytes: 18500000 }],
  };

  const service = createMonitorService(mockRepo);
  const tmpDist = fs.mkdtempSync(path.join(os.tmpdir(), 'boxpulse-dist-'));
  fs.writeFileSync(path.join(tmpDist, 'index.html'), '<!doctype html><title>BoxPulse</title>');

  const config = {
    port: 0,
    host: '127.0.0.1',
    authUser: 'admin',
    authPass: 'StrongTestPass!99',
    allowOnlyPrivate: true,
    requireCfAccess: false,
    cfTeam: '',
    cfAud: '',
  };

  const server = createBoxPulseServer({ config, service, distDir: tmpDist });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const authHeader = `Basic ${Buffer.from('admin:StrongTestPass!99').toString('base64')}`;

  try {
    // 1. Reject unauthenticated request
    const unauth = await fetch(`${baseUrl}/api/v1/health`);
    assert.equal(unauth.status, 401);

    // 2. Reject wrong password
    const badAuth = await fetch(`${baseUrl}/api/v1/health`, {
      headers: { Authorization: `Basic ${Buffer.from('admin:wrong').toString('base64')}` },
    });
    assert.equal(badAuth.status, 401);

    // 3. Authenticated health & overview
    const health = await fetch(`${baseUrl}/api/v1/health`, { headers: { Authorization: authHeader } });
    assert.equal(health.status, 200);
    assert.equal((await health.json()).app, 'BoxPulse');

    const [ov1Res, ov2Res] = await Promise.all([
      fetch(`${baseUrl}/api/v1/overview`, { headers: { Authorization: authHeader } }),
      fetch(`${baseUrl}/api/v1/overview`, { headers: { Authorization: authHeader } }),
    ]);
    assert.equal(ov1Res.status, 200);
    assert.equal(ov2Res.status, 200);
    const ov = await ov1Res.json();
    assert.equal(ov.cpu.source, 'termux-processes');
    assert.equal(ov.temperature.available, false);
    assert.equal(ov.pm2Services.length, 1);
    assert.equal(ov.ports[0].port, 9090);
    assert.equal(overviewCalls, 1, 'Concurrent overview requests should coalesce into 1 repo poll');

    // 4. Packages caching & refresh=1
    const pkg1 = await (await fetch(`${baseUrl}/api/v1/packages`, { headers: { Authorization: authHeader } })).json();
    const pkg2 = await (await fetch(`${baseUrl}/api/v1/packages`, { headers: { Authorization: authHeader } })).json();
    assert.equal(pkg1.aptPackages.length, 2);
    assert.equal(pkg2.npmGlobal[0].name, 'pm2');
    assert.equal(packageCalls, 1);

    await fetch(`${baseUrl}/api/v1/packages?refresh=1`, { headers: { Authorization: authHeader } });
    assert.equal(packageCalls, 2);

    // 5. SPA serving
    const htmlRes = await fetch(`${baseUrl}/`, { headers: { Authorization: authHeader } });
    assert.equal(htmlRes.status, 200);
    assert.ok((await htmlRes.text()).includes('BoxPulse'));
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDist, { recursive: true, force: true });
  }
}

async function main() {
  await testIpAllowlist();
  await testConfigFailClosed();
  await testCloudflareAccessVerification();
  await testServiceAndHttpEndpoints();
  console.log('ALL_BOXPULSE_TESTS_PASSED');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
