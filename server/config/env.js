'use strict';

const fs = require('node:fs');
const path = require('node:path');

const PLACEHOLDER_PASS = 'CHANGE_ME_STRONG_PASSWORD';

function loadDotEnv(envPath) {
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let val = line.slice(eqIndex + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

function parseBool(value, defaultValue) {
  if (value === undefined || value === '') return defaultValue;
  return String(value).toLowerCase() === 'true' || value === '1';
}

function loadConfig(rootDir = path.resolve(__dirname, '../..')) {
  loadDotEnv(path.join(rootDir, '.env'));

  const port = Number.parseInt(process.env.BOXPULSE_PORT || '9090', 10);
  const host = process.env.BOXPULSE_HOST || '0.0.0.0';
  const authUser = process.env.BOXPULSE_USER || 'admin';
  const authPass = process.env.BOXPULSE_PASS || '';
  const allowOnlyPrivate = parseBool(process.env.BOXPULSE_ALLOW_ONLY_PRIVATE, true);
  const requireCfAccess = parseBool(process.env.BOXPULSE_REQUIRE_CF_ACCESS, false);
  const cfTeam = (process.env.BOXPULSE_CF_TEAM || '').trim();
  const cfAud = (process.env.BOXPULSE_CF_AUD || '').trim();

  if (!authPass || authPass === PLACEHOLDER_PASS) {
    throw new Error(
      'BOXPULSE_PASS is required and must not use the default placeholder. Set it in .env or environment variables.'
    );
  }

  if (requireCfAccess && (!cfTeam || !cfAud)) {
    throw new Error(
      'BOXPULSE_CF_TEAM and BOXPULSE_CF_AUD are required when BOXPULSE_REQUIRE_CF_ACCESS=true.'
    );
  }

  return {
    port: Number.isNaN(port) ? 9090 : port,
    host,
    authUser,
    authPass,
    allowOnlyPrivate,
    requireCfAccess,
    cfTeam,
    cfAud,
  };
}

module.exports = { loadConfig, PLACEHOLDER_PASS };
