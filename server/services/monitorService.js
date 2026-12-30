'use strict';

const os = require('node:os');
const path = require('node:path');
const defaultRepo = require('../repositories/systemRepository');

const PACKAGE_CACHE_TTL_MS = 30_000;
const OVERVIEW_COALESCE_MS = 1_500;
const CPU_SAMPLE_STALE_MS = 15_000;

function createMonitorService(repo = defaultRepo) {
  let prevCpuSample = null;
  let prevCpuSampleAt = 0;
  let lastCpuPercent = null;
  let cachedPackages = null;
  let cachedPackagesAt = 0;
  let cachedOverview = null;
  let cachedOverviewAt = 0;
  let inflightOverviewPromise = null;

  function sampleSystemCpu() {
    const now = Date.now();
    const cur = repo.readProcStatCpu();
    if (!cur) return null;
    if (prevCpuSample && now - prevCpuSampleAt <= CPU_SAMPLE_STALE_MS) {
      const totalDiff = cur.total - prevCpuSample.total;
      const idleDiff = cur.idle - prevCpuSample.idle;
      if (totalDiff > 0) {
        lastCpuPercent = Math.max(0, Math.min(100, ((totalDiff - idleDiff) / totalDiff) * 100));
      }
    } else {
      lastCpuPercent = null;
    }
    prevCpuSample = cur;
    prevCpuSampleAt = now;
    return lastCpuPercent;
  }

  function parseStorage(dfRes) {
    if (!dfRes.ok) return [];
    const lines = dfRes.stdout.trim().split('\n').slice(1);
    const mounts = [];
    const seen = new Set();
    const ignoreFs = new Set(['tmpfs', 'devtmpfs', 'none', 'overlay', 'udev']);

    for (const line of lines) {
      const parts = line.trim().split(/\s+/);
      if (parts.length < 6) continue;
      const filesystem = parts[0];
      const totalKb = Number.parseInt(parts[1], 10);
      const usedKb = Number.parseInt(parts[2], 10);
      const availKb = Number.parseInt(parts[3], 10);
      const mount = parts.slice(5).join(' ');

      if (Number.isNaN(totalKb) || totalKb === 0) continue;
      if (ignoreFs.has(filesystem)) continue;
      if (/^\/(apex|dev|proc|sys|mnt\/runtime)/.test(mount)) continue;

      const dedupKey = `${filesystem}:${totalKb}`;
      if (seen.has(dedupKey) && !mount.includes('/storage')) continue;
      seen.add(dedupKey);

      let label = mount;
      if (mount === '/data' || mount.includes('com.termux')) {
        label = 'Internal Storage (/data)';
      } else if (mount.includes('/storage/emulated')) {
        label = 'Shared Internal (/storage/emulated)';
      } else if (/^\/storage\/[0-9A-Fa-f-]+/.test(mount)) {
        label = `USB / External (${path.basename(mount)})`;
      }

      mounts.push({
        label,
        filesystem,
        mount,
        totalBytes: totalKb * 1024,
        usedBytes: usedKb * 1024,
        availBytes: availKb * 1024,
        percent: Number(((usedKb / totalKb) * 100).toFixed(1)),
      });
    }
    return mounts;
  }

  function parsePm2(pm2Res) {
    if (!pm2Res.ok || !pm2Res.stdout.trim()) return [];
    try {
      const list = JSON.parse(pm2Res.stdout);
      if (!Array.isArray(list)) return [];
      return list.map((item) => {
        const env = item.pm2_env || {};
        const monit = item.monit || {};
        const uptimeMs = env.pm_uptime && env.status === 'online' ? Math.max(0, Date.now() - env.pm_uptime) : 0;
        return {
          name: item.name || 'unknown',
          pid: item.pid || null,
          status: env.status || 'unknown',
          cpuPercent: typeof monit.cpu === 'number' ? Number(monit.cpu.toFixed(1)) : 0,
          memoryBytes: typeof monit.memory === 'number' ? monit.memory : 0,
          restarts: env.restart_time || 0,
          uptimeSeconds: Math.floor(uptimeMs / 1000),
        };
      });
    } catch {
      return [];
    }
  }

  function parseProcesses(procRaw) {
    if (!procRaw || procRaw.format === 'none' || !procRaw.stdout.trim()) return [];
    const lines = procRaw.stdout.trim().split('\n').slice(1);
    const processes = [];

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (procRaw.format === 'full') {
        const m = /^(\d+)\s+([\d.]+)\s+([\d.]+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(.*)$/.exec(trimmed);
        if (!m) continue;
        processes.push({
          pid: Number.parseInt(m[1], 10),
          cpuPercent: Number.parseFloat(m[2]) || 0,
          memPercent: Number.parseFloat(m[3]) || 0,
          rssBytes: (Number.parseInt(m[4], 10) || 0) * 1024,
          elapsed: m[5],
          name: m[6],
          command: m[7],
        });
      } else if (procRaw.format === 'compact') {
        const m = /^(\d+)\s+([\d.]+)\s+(\d+)\s+(.*)$/.exec(trimmed);
        if (!m) continue;
        const cmd = m[4];
        processes.push({
          pid: Number.parseInt(m[1], 10),
          cpuPercent: Number.parseFloat(m[2]) || 0,
          memPercent: 0,
          rssBytes: (Number.parseInt(m[3], 10) || 0) * 1024,
          elapsed: '-',
          name: path.basename(cmd.split(/\s+/)[0] || 'proc'),
          command: cmd,
        });
      }
    }

    processes.sort((a, b) => b.rssBytes - a.rssBytes);
    return processes;
  }

  function parsePorts(socketOutput) {
    if (!socketOutput) return [];
    const ports = [];
    const seen = new Set();
    for (const line of socketOutput.trim().split('\n')) {
      if (!/LISTEN/i.test(line)) continue;
      const m = /(?:\*|[\d.]+|\[[^\]]+\]):(\d+)\s/.exec(line);
      if (!m) continue;
      const port = Number.parseInt(m[1], 10);
      if (seen.has(port)) continue;
      seen.add(port);
      const addrMatch = /([^\s]+:\d+)\s/.exec(line);
      ports.push({
        port,
        address: addrMatch ? addrMatch[1] : `*:${port}`,
      });
    }
    ports.sort((a, b) => a.port - b.port);
    return ports;
  }

  async function collectFreshOverview() {
    const sysCpu = sampleSystemCpu();
    const cpus = os.cpus() || [];
    const coreCount = cpus.length || 4;
    const frequenciesMhz = repo.readCpuFrequencies();
    const memRaw = repo.readMemoryRaw();
    const zones = repo.readThermalZones();

    const [dfRes, pm2Res, procRaw, socketOutput] = await Promise.all([
      repo.readDfPosix(),
      repo.readPm2Json(),
      repo.readProcessesRaw(),
      repo.readListeningSockets(),
    ]);

    const processes = parseProcesses(procRaw);
    const pm2Services = parsePm2(pm2Res);
    const storage = parseStorage(dfRes);
    const ports = parsePorts(socketOutput);

    let cpuPercent = sysCpu;
    let cpuSource = 'system';
    if (cpuPercent === null) {
      const procCpuSum = processes.reduce((sum, p) => sum + (p.cpuPercent || 0), 0);
      cpuPercent = Number(Math.min(100, procCpuSum / coreCount).toFixed(1));
      cpuSource = 'termux-processes';
    } else {
      cpuPercent = Number(cpuPercent.toFixed(1));
    }

    const usedBytes = Math.max(0, memRaw.totalBytes - memRaw.availableBytes);
    const memory = {
      totalBytes: memRaw.totalBytes,
      usedBytes,
      availableBytes: memRaw.availableBytes,
      percent: memRaw.totalBytes > 0 ? Number(((usedBytes / memRaw.totalBytes) * 100).toFixed(1)) : 0,
      swapTotalBytes: memRaw.swapTotalBytes,
      swapUsedBytes: Math.max(0, memRaw.swapTotalBytes - memRaw.swapFreeBytes),
      source: memRaw.source,
    };

    const cpuZone = zones.find((z) => /cpu|soc|tsens|ap/i.test(z.type)) || zones[0];
    const temperature = zones.length > 0
      ? { available: true, primaryCelsius: cpuZone.celsius, zones, note: null }
      : {
          available: false,
          primaryCelsius: null,
          zones: [],
          note: 'ระบบ Android (Non-Root / SELinux) จำกัดสิทธิ์การอ่านเซนเซอร์ความร้อนโดยตรง',
        };

    return {
      appName: 'BoxPulse',
      timestamp: new Date().toISOString(),
      host: {
        hostname: os.hostname(),
        platform: `${os.platform()} ${os.arch()}`,
        kernel: os.release(),
        uptimeSeconds: Math.floor(os.uptime()),
        nodeVersion: process.version,
      },
      cpu: {
        percent: cpuPercent,
        source: cpuSource,
        cores: coreCount,
        frequenciesMhz,
        loadAvg: repo.readLoadAvg(),
      },
      memory,
      temperature,
      storage,
      pm2Services,
      processes,
      ports,
    };
  }

  async function getOverview() {
    const now = Date.now();
    if (cachedOverview && now - cachedOverviewAt < OVERVIEW_COALESCE_MS) {
      return cachedOverview;
    }
    if (!inflightOverviewPromise) {
      inflightOverviewPromise = collectFreshOverview()
        .then((snapshot) => {
          cachedOverview = snapshot;
          cachedOverviewAt = Date.now();
          return snapshot;
        })
        .finally(() => {
          inflightOverviewPromise = null;
        });
    }
    return inflightOverviewPromise;
  }

  async function getPackages(forceRefresh = false) {
    const now = Date.now();
    if (!forceRefresh && cachedPackages && now - cachedPackagesAt < PACKAGE_CACHE_TTL_MS) {
      return cachedPackages;
    }

    const [dpkgRes, npmRes] = await Promise.all([
      repo.readAptPackagesRaw(),
      repo.readNpmGlobalRaw(),
    ]);

    const aptPackages = [];
    if (dpkgRes.ok) {
      for (const line of dpkgRes.stdout.trim().split('\n')) {
        const [name, version, sizeKb] = line.split('\t');
        if (!name) continue;
        aptPackages.push({
          name,
          version: version || '',
          sizeBytes: (Number.parseInt(sizeKb || '0', 10) || 0) * 1024,
        });
      }
      aptPackages.sort((a, b) => a.name.localeCompare(b.name));
    }

    const npmGlobal = [];
    if (npmRes.ok && npmRes.stdout.trim()) {
      try {
        const parsed = JSON.parse(npmRes.stdout);
        const deps = parsed.dependencies || {};
        for (const [name, info] of Object.entries(deps)) {
          npmGlobal.push({ name, version: (info && info.version) || '' });
        }
        npmGlobal.sort((a, b) => a.name.localeCompare(b.name));
      } catch {
        // ignore invalid json
      }
    }

    cachedPackages = {
      aptPackages,
      npmGlobal,
      localBins: repo.readLocalBinaries(),
      collectedAt: new Date().toISOString(),
    };
    cachedPackagesAt = now;
    return cachedPackages;
  }

  sampleSystemCpu();
  return { getOverview, getPackages };
}

module.exports = { createMonitorService };
