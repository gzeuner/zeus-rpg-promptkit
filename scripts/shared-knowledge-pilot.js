'use strict';

const fs = require('node:fs');
const { createSharedPilotServer } = require('../src/projectIntelligence/sharedPilotServer');

function main(env = process.env) {
  if (env.ZEUS_SHARED_KNOWLEDGE_PILOT !== 'enabled') {
    throw new TypeError('Shared knowledge pilot mode is disabled');
  }
  const mode = process.argv[2];
  if (mode !== 'mcp' && mode !== 'admin') {
    throw new TypeError('Expected mode mcp or admin');
  }
  const port = Number(env.ZEUS_PILOT_PORT ?? (mode === 'mcp' ? 4790 : 4791));
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new TypeError('Invalid pilot port');
  const bind = env.ZEUS_PILOT_BIND ?? '127.0.0.1';
  if (bind !== '127.0.0.1' && bind !== '::1') {
    if (!(bind === '0.0.0.0' && env.ZEUS_PILOT_ALLOW_CONTAINER_BIND === '1')) {
      throw new TypeError('Pilot listeners bind to loopback unless container bind is explicit');
    }
  }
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
  server.listen(port, bind, () => {
    console.log(`Shared knowledge pilot (${mode}) ready.`);
  });
}

if (require.main === module) {
  try {
    main();
  } catch (err) {
    const code = err && err.code ? String(err.code) : 'STARTUP_FAILED';
    console.error(
      `Shared knowledge pilot startup failed (${code}). Check the mode, configuration, secret and storage.`
    );
    process.exitCode = 1;
  }
}

module.exports = { main };
