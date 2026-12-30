'use strict';

const path = require('node:path');
const { loadConfig } = require('./config/env');
const { createMonitorService } = require('./services/monitorService');
const { createBoxPulseServer } = require('./controllers/monitorController');

const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'client', 'dist');

const config = loadConfig(rootDir);
const service = createMonitorService();
const server = createBoxPulseServer({ config, service, distDir });

server.listen(config.port, config.host, () => {
  console.log(
    `[BoxPulse] listening on http://${config.host}:${config.port} ` +
    `(privateOnly=${config.allowOnlyPrivate}, cfAccess=${config.requireCfAccess})`
  );
});

process.on('SIGTERM', () => server.close(() => process.exit(0)));
process.on('SIGINT', () => server.close(() => process.exit(0)));
