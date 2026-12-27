'use strict';

const fs = require('node:fs');
const { createSharedPilotServer } = require('../src/projectIntelligence/sharedPilotServer');

function main(env = process.env) {
  const mode = process.argv[2];
  if (mode !== 'mcp' && mode !== 'admin') {
    throw new TypeError('Expected mode mcp or admin');
  }
  const port = Number(env.ZEUS_PILOT_PORT ?? (mode === 'mcp' ? 4790 : 4791));
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new TypeError('Invalid pilot port');
  const config = JSON.parse(fs.readFileSync(env.ZEUS_PILOT_CONFIG_FILE, 'utf8'));
  const clientSecret = fs.readFileSync(env.ZEUS_PILOT_SECRET_FILE, 'utf8').replace(/\r?\n$/, '');
  const server = createSharedPilotServer({
    mode,
    config,
    root: env.ZEUS_PILOT_STORE,
    clientSecret,
  });
  server.once('error', () => {
    console.error('Shared knowledge pilot listener failed.');
    process.exitCode = 1;
  });
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => server.close());
  }
  server.listen(port, env.ZEUS_PILOT_BIND ?? '127.0.0.1', () => {
    console.log(`Shared knowledge pilot (${mode}) ready.`);
  });
}

if (require.main === module) {
  try {
    main();
  } catch {
    console.error(
      'Shared knowledge pilot startup failed. Check the mode, configuration, secret and storage.'
    );
    process.exitCode = 1;
  }
}
