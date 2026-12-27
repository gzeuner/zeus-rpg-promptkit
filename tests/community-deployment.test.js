const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { startLocalUiServer } = require('../src/ui/localUiServer');
const { parseIncomingMessages } = require('../src/mcp/stdioTransport');

const ROOT = path.resolve(__dirname, '..');
const LOCAL_CLI_ENV = { PATH: process.env.PATH, NODE_PATH: process.env.NODE_PATH };
const dockerfile = fs.readFileSync(path.join(ROOT, 'Dockerfile'), 'utf8');
const compose = fs.readFileSync(path.join(ROOT, 'docker-compose.yml'), 'utf8');
const localMcp = compose.split(/^ {2}local-mcp:\s*$/m)[1]?.split(/^volumes:\s*$/m)[0] || '';
const docs = fs.readFileSync(path.join(ROOT, 'docs/deployment/community-container.md'), 'utf8');
const workflow = fs.readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8');

test('community image is pinned and runs as a non-root user', () => {
  assert.match(dockerfile, /^FROM node:22\.18\.0-bookworm-slim$/m);
  assert.match(dockerfile, /^USER node$/m);
  assert.match(dockerfile, /npm ci --omit=dev/);
  assert.match(dockerfile, /ENTRYPOINT \["node", "cli\/zeus\.js"\]/);
  assert.match(dockerfile, /CMD \["--help"\]/);
  assert.doesNotMatch(dockerfile, /USER root|sudo|curl .*https?:/i);
});

test('compose profiles keep local access and writable artifacts bounded', () => {
  assert.match(compose, /profiles: \[zeus\]/);
  assert.match(compose, /profiles: \[local-provider\]/);
  assert.equal((compose.match(/127\.0\.0\.1:4782:4782/g) || []).length, 2);
  assert.equal((compose.match(/read_only: true/g) || []).length, 3);
  assert.equal((compose.match(/zeus-artifacts:\/data\/artifacts/g) || []).length, 2);
  assert.equal((compose.match(/tmpfs:/g) || []).length, 3);
  assert.equal((compose.match(/no-new-privileges:true/g) || []).length, 3);
  assert.equal((compose.match(/cap_drop: \[ALL\]/g) || []).length, 3);
  assert.match(compose, /ZEUS_PROVIDER_ENDPOINT/);
  assert.match(compose, /ZEUS_PROVIDER_MODEL/);
  assert.doesNotMatch(compose, /privileged:\s*true|network_mode:\s*host|pid:\s*host/i);
  assert.equal((compose.match(/'--host', '0\.0\.0\.0'/g) || []).length, 2);
  assert.doesNotMatch(compose, /0\.0\.0\.0:4782:4782|hostPath:|docker\.sock/i);
  assert.doesNotMatch(compose, /(password|token|secret|private[_-]?key)\s*[:=]\s*[^$\s}]+/i);
});

test('local MCP uses offline stdio and mounts only the named output volume', () => {
  assert.match(localMcp, /^ {4}profiles: \[local-mcp\]$/m);
  assert.match(localMcp, /^ {4}working_dir: \/app$/m);
  assert.match(localMcp, /^ {4}network_mode: none$/m);
  assert.match(localMcp, /^ {4}stdin_open: true$/m);
  assert.match(localMcp, /^ {4}tty: false$/m);
  assert.match(localMcp, /^ {4}read_only: true$/m);
  assert.match(localMcp, /^ {6}ZEUS_OUTPUT_ROOT: \/app\/output$/m);
  assert.match(
    localMcp,
    /^ {6}- \/app\/\.local:rw,noexec,nosuid,size=32m,uid=1000,gid=1000,mode=0700$/m
  );
  assert.match(
    localMcp,
    /^ {4}volumes:\s*^ {6}- zeus-artifacts:\/app\/output\s*^ {4}security_opt:/m
  );
  assert.doesNotMatch(localMcp, /^ {4}(ports|expose|networks|env_file):/m);
  assert.match(compose, /ZEUS_PROVIDER_ENDPOINT: '\$\{ZEUS_PROVIDER_ENDPOINT:-\}'/);
  assert.match(compose, /ZEUS_PROVIDER_MODEL: '\$\{ZEUS_PROVIDER_MODEL:-\}'/);
});

test('the local MCP container command lists tools and analyzes synthetic input over stdio', t => {
  const command = localMcp.match(/^ {4}command: \[(.*)\]$/m)?.[1] || '';
  const args = [...command.matchAll(/'([^']+)'/g)].map(match => match[1]);
  assert.deepEqual(args, ['mcp', 'serve', '--stdio', 'true', '--tool-pack', 'local-evidence']);
  const tempRoot = fs.realpathSync(os.tmpdir());
  const workspace = fs.mkdtempSync(path.join(tempRoot, 'zeus-deployment-'));
  t.after(() => {
    assert.equal(path.dirname(fs.realpathSync(workspace)), tempRoot);
    fs.rmSync(workspace, { recursive: true, force: true });
  });
  fs.mkdirSync(path.join(workspace, 'source'));
  fs.writeFileSync(
    path.join(workspace, 'source', 'DEMOITEM.rpgle'),
    '**free\nctl-opt dftactgrp(*no);\n*inlr = *on;\n'
  );
  const requests = [
    { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'zeus.analyze',
        arguments: { source: 'source', program: 'DEMOITEM', out: 'output' },
      },
    },
  ];
  const result = spawnSync(process.execPath, [path.join(ROOT, 'cli/zeus.js'), ...args], {
    cwd: workspace,
    env: LOCAL_CLI_ENV,
    input: requests.map(request => `${JSON.stringify(request)}\n`).join(''),
    timeout: 15000,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, String(result.stderr));
  const { messages, pending } = parseIncomingMessages(result.stdout);
  assert.equal(pending.length, 0);
  assert.equal(messages.length, 2);
  const responses = new Map(
    messages.map(message => {
      const response = JSON.parse(message);
      return [response.id, response];
    })
  );
  const toolNames = new Set(responses.get(1).result.tools.map(tool => tool.name));
  assert.ok(toolNames.has('zeus.analyze'));
  assert.ok(toolNames.has('zeus.search-source'));
  assert.ok(!toolNames.has('zeus.query-sql'));
  assert.ok(!toolNames.has('zeus.fetch-member'));
  assert.ok(!toolNames.has('zeus.write-sql'));
  assert.equal(responses.get(2).result?.isError, false, JSON.stringify(responses.get(2)));
  assert.ok(fs.existsSync(path.join(workspace, 'output', 'DEMOITEM', 'analyze-run-manifest.json')));
});

test('container listener bind is explicitly supported without changing the local default', async () => {
  const started = await startLocalUiServer({ outputRoot: ROOT, host: '0.0.0.0', port: 0 });
  try {
    const response = await fetch(`http://127.0.0.1:${started.port}/api/health`);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).ok, true);
  } finally {
    await new Promise(resolve => started.server.close(resolve));
  }
});

test('community docs state reference limitations and secret/model boundaries', () => {
  assert.match(docs, /not a production certification/i);
  assert.match(docs, /non-root/i);
  assert.match(docs, /read-only root filesystem/i);
  assert.match(docs, /127\.0\.0\.1:4782/);
  assert.match(docs, /No model is downloaded/i);
  assert.match(docs, /No credential is included/i);
  assert.match(docs, /private Enterprise module/i);
  assert.match(docs, /docker compose.* run --rm --no-deps -T local-mcp/);
  assert.match(docs, /network_mode: none/);
  assert.match(docs, /\/app\/source:ro/);
  assert.match(docs, /\/app\/output/);
  assert.doesNotMatch(docs, /production-ready|certified for production/i);
});

test('community docs provide a synthetic external secret-injection example', () => {
  assert.match(docs, /Synthetic secret-injection example/);
  assert.match(docs, /\.env\.zeus\.local/);
  assert.match(docs, /ZEUS_FETCH_PASSWORD=synthetic-placeholder-only/);
  assert.match(docs, /--env-file \.env\.zeus\.local/);
  assert.match(docs, /--env ZEUS_FETCH_PASSWORD/);
  assert.match(docs, /outside the image/i);
  assert.match(docs, /outside source control/i);
  assert.doesNotMatch(docs, /AKIA[0-9A-Z]{16}|BEGIN (RSA|OPENSSH|PRIVATE) KEY/i);
});

test('CI provides real container evidence without suppressing failures', () => {
  const section = workflow.slice(
    workflow.indexOf('community-container:'),
    workflow.indexOf('  # Boundary guards')
  );
  assert.match(section, /runs-on: ubuntu-latest/);
  assert.match(section, /npm run test:deployment:community/);
  assert.match(section, /docker compose --profile zeus config --quiet/);
  assert.match(section, /docker build --pull/);
  assert.match(section, /docker run --rm --read-only/);
  assert.match(section, /--mount type=tmpfs,destination=\/data\/artifacts/);
  assert.match(section, /docker compose .* up -d/);
  assert.match(section, /127\.0\.0\.1:4782\/api\/health/);
  assert.match(section, /docker compose .* down .*--volumes/);
  assert.match(section, /curl .*--fail/);
  assert.match(section, /trap cleanup EXIT/);
  assert.doesNotMatch(section, /continue-on-error|\|\|\s*true/);
});
test('local CLI help smoke is offline and does not require a provider', () => {
  const result = spawnSync(process.execPath, [path.join(ROOT, 'cli/zeus.js'), '--help'], {
    cwd: ROOT,
    encoding: 'utf8',
    env: LOCAL_CLI_ENV,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Usage:/);
  assert.match(result.stdout, /zeus.*analyze/);
});
