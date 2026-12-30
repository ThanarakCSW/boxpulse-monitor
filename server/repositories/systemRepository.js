'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const EXEC_TIMEOUT_MS = 3_500;

function runCmd(bin, args = [], timeout = EXEC_TIMEOUT_MS) {
  return new Promise((resolve) => {
    execFile(bin, args, { timeout, maxBuffer: 2 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        resolve({ ok: false, stdout: stdout || '', stderr: stderr || err.message });
        return;
      }
      resolve({ ok: true, stdout: stdout || '', stderr: stderr || '' });
    });
  });
}

function readTextSafe(filePath) {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
}

function readProcStatCpu() {
  const raw = readTextSafe('/proc/stat');
  if (!raw) return null;
  const line = raw.split('\n').find((l) => l.startsWith('cpu '));
  if (!line) return null;
  const parts = line.trim().split(/\s+/).slice(1).map(Number);
  if (parts.length < 4 || parts.some(Number.isNaN)) return null;
  const idle = parts[3] + (parts[4] || 0);
  const total = parts.reduce((sum, n) => sum + n, 0);
  return { idle, total };
}

function readCpuFrequencies() {
  const freqs = [];
  for (let i = 0; i < 16; i += 1) {
    const raw = readTextSafe(`/sys/devices/system/cpu/cpu${i}/cpufreq/scaling_cur_freq`);
    if (raw === null) break;
    const khz = Number.parseInt(raw.trim(), 10);
    if (!Number.isNaN(khz) && khz > 0) {
      freqs.push(Math.round(khz / 1000));
    }
  }
  return freqs;
}

function readLoadAvg() {
  const raw = readTextSafe('/proc/loadavg');
  if (raw) {
    return raw.trim().split(/\s+/).slice(0, 3).map(Number);
  }
  return os.loadavg().map((v) => Number(v.toFixed(2)));
}

function readMemoryRaw() {
  const raw = readTextSafe('/proc/meminfo');
  if (raw) {
    const map = {};
    for (const line of raw.split('\n')) {
      const m = /^([^:]+):\s+(\d+)/.exec(line);
      if (m) map[m[1]] = Number.parseInt(m[2], 10) * 1024;
    }
    const totalBytes = map.MemTotal || os.totalmem();
    const availableBytes = map.MemAvailable || (map.MemFree || os.freemem()) + (map.Buffers || 0) + (map.Cached || 0);
    return {
      totalBytes,
      availableBytes,
      swapTotalBytes: map.SwapTotal || 0,
      swapFreeBytes: map.SwapFree || 0,
      source: 'proc-meminfo',
    };
  }
  return {
    totalBytes: os.totalmem(),
    availableBytes: os.freemem(),
    swapTotalBytes: 0,
    swapFreeBytes: 0,
    source: 'os-fallback',
  };
}

function readThermalZones() {
  const zones = [];
  const baseDir = '/sys/class/thermal';
  try {
    const entries = fs.readdirSync(baseDir).filter((name) => name.startsWith('thermal_zone'));
    for (const entry of entries) {
      const tempRaw = readTextSafe(path.join(baseDir, entry, 'temp'));
      if (tempRaw === null) continue;
      const val = Number.parseFloat(tempRaw.trim());
      if (Number.isNaN(val)) continue;
      const celsius = val > 200 ? val / 1000 : val;
      if (celsius < -20 || celsius > 130) continue;
      const typeRaw = readTextSafe(path.join(baseDir, entry, 'type'));
      zones.push({
        zone: entry,
        type: typeRaw ? typeRaw.trim() : entry,
        celsius: Number(celsius.toFixed(1)),
      });
    }
  } catch {
    // Expected on non-root Android 10 SELinux devices
  }
  return zones;
}

async function readDfPosix() {
  return runCmd('df', ['-kP']);
}

async function readPm2Json() {
  return runCmd('pm2', ['jlist'], 4_000);
}

async function readProcessesRaw() {
  let res = await runCmd('ps', ['-eo', 'pid,pcpu,pmem,rss,etime,comm,args']);
  if (res.ok) return { format: 'full', stdout: res.stdout };
  res = await runCmd('ps', ['-eo', 'pid,pcpu,rss,args']);
  if (res.ok) return { format: 'compact', stdout: res.stdout };
  return { format: 'none', stdout: '' };
}

async function readListeningSockets() {
  const ss = await runCmd('ss', ['-tln']);
  if (ss.ok) return ss.stdout;
  const netstat = await runCmd('netstat', ['-tln']);
  return netstat.ok ? netstat.stdout : '';
}

async function readAptPackagesRaw() {
  return runCmd('dpkg-query', ['-W', '-f=${Package}\t${Version}\t${Installed-Size}\n'], 5_000);
}

async function readNpmGlobalRaw() {
  return runCmd('npm', ['list', '-g', '--depth=0', '--json'], 5_000);
}

function readLocalBinaries() {
  const bins = [];
  const dir = path.join(os.homedir(), '.local', 'bin');
  try {
    for (const file of fs.readdirSync(dir)) {
      const stat = fs.statSync(path.join(dir, file));
      if (stat.isFile()) {
        bins.push({ name: file, sizeBytes: stat.size });
      }
    }
    bins.sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    // ~/.local/bin may not exist
  }
  return bins;
}

module.exports = {
  readProcStatCpu,
  readCpuFrequencies,
  readLoadAvg,
  readMemoryRaw,
  readThermalZones,
  readDfPosix,
  readPm2Json,
  readProcessesRaw,
  readListeningSockets,
  readAptPackagesRaw,
  readNpmGlobalRaw,
  readLocalBinaries,
};
