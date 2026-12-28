'use strict';

const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const test = require('node:test');
const { createSharedKnowledgeHttpHandler } = require('../src/mcp/sharedKnowledgeHttp');

const PROTOCOL = '2025-11-25';
const QUERY = 'zeus.shared-knowledge.query';
const STATUS = 'zeus.shared-knowledge.status';
const ORIGIN = 'https://workbench.example';
const METADATA = 'https://workbench.example/.well-known/oauth-protected-resource/mcp';

function message(method, params, id = 1) {
  return { jsonrpc: '2.0', id, method, params };
}

function call(name, args, id = 1) {
  return message('tools/call', { name, arguments: args }, id);
}

function syntheticService(calls) {
  const allowedGroups = new Map([
    ['alpha', 'alpha-read'],
    ['beta', 'beta-read'],
    ['unreleased', 'alpha-read'],
  ]);
  function authorize(principal, areaId) {
    if (!principal.groups.includes(allowedGroups.get(areaId))) {
      throw new Error(`Synthetic denial diagnostic for ${areaId}`);
    }
  }
  return {
    query(principal, args) {
      calls.push({ operation: 'query', principal, args });
      authorize(principal, args.areaId);
      return { snapshotId: 'snapshot-alpha', hits: [{ title: 'DEMOITEM' }] };
    },
    status(principal, args) {
      calls.push({ operation: 'status', principal, args });
      authorize(principal, args.areaId);
      return args.areaId === 'unreleased' ? undefined : { snapshotId: 'snapshot-alpha' };
    },
  };
}

function syntheticAuthenticator(req) {
  if (req.headers.authorization !== 'Bearer synthetic-reader') return null;
  return { subject: 'demo-reader', groups: ['alpha-read'] };
}

async function setup(t, overrides = {}) {
  const calls = [];
  const server = http.createServer(
    createSharedKnowledgeHttpHandler({
      service: syntheticService(calls),
      authenticate: syntheticAuthenticator,
      allowedOrigins: [ORIGIN],
      resourceMetadataUrl: METADATA,
      ...overrides,
    })
  );
  const listening = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await listening;
  t.after(() => new Promise(resolve => server.close(resolve)));
  const endpoint = `http://127.0.0.1:${server.address().port}/mcp`;

  async function post(body, headers = {}) {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer synthetic-reader',
        Accept: 'application/json, text/event-stream',
        'Content-Type': 'application/json',
        'MCP-Protocol-Version': PROTOCOL,
        ...headers,
      },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
    const text = await response.text();
    return {
      status: response.status,
      headers: response.headers,
      result: text && JSON.parse(text),
      text,
    };
  }

  return { endpoint, post, calls };
}

test('requires a host authenticator and a protected resource metadata URL without credentials', () => {
  const service = syntheticService([]);
  assert.throws(() => createSharedKnowledgeHttpHandler({ service }), /authenticate is required/);
  assert.throws(
    () =>
      createSharedKnowledgeHttpHandler({
        service,
        authenticate: syntheticAuthenticator,
        resourceMetadataUrl: 'http://workbench.example/metadata',
      }),
    /HTTPS protected resource metadata URL/
  );
});

test('negotiates initialization and serves only read tools over stateless JSON POST', async t => {
  const { endpoint, post, calls } = await setup(t);
  const init = await post(
    message('initialize', {
      protocolVersion: PROTOCOL,
      capabilities: {},
      clientInfo: { name: 'synthetic-client', version: '1' },
    })
  );
  assert.equal(init.status, 200);
  assert.equal(init.headers.get('content-type'), 'application/json');
  assert.equal(init.headers.get('cache-control'), 'no-store');
  assert.equal(init.headers.has('mcp-session-id'), false);
  assert.equal(init.result.result.protocolVersion, PROTOCOL);
  assert.deepEqual(init.result.result.capabilities, { tools: { listChanged: false } });

  const notification = await post({ jsonrpc: '2.0', method: 'notifications/initialized' });
  assert.equal(notification.status, 202);
  assert.equal(notification.text, '');
  const list = await post(message('tools/list'));
  assert.deepEqual(
    list.result.result.tools.map(tool => tool.name),
    [QUERY, STATUS]
  );
  assert.ok(list.result.result.tools.every(tool => tool.annotations.readOnlyHint));

  const query = await post(
    call(QUERY, { areaId: 'alpha', query: 'demo', limit: 3 }, 'request-id'),
    {
      Origin: ORIGIN,
    }
  );
  assert.equal(query.status, 200);
  assert.equal(query.result.id, 'request-id');
  assert.deepEqual(query.result.result.structuredContent, {
    snapshotId: 'snapshot-alpha',
    hits: [{ title: 'DEMOITEM' }],
  });
  assert.deepEqual(calls, [
    {
      operation: 'query',
      principal: { subject: 'demo-reader', groups: ['alpha-read'] },
      args: { areaId: 'alpha', query: 'demo', limit: 3 },
    },
  ]);

  const status = await post(call(STATUS, { areaId: 'alpha' }));
  assert.deepEqual(status.result.result.structuredContent, { snapshotId: 'snapshot-alpha' });
  const unreleased = await post(call(STATUS, { areaId: 'unreleased' }));
  assert.deepEqual(unreleased.result.result.structuredContent, { release: null });
  const get = await fetch(endpoint, { headers: { Accept: 'text/event-stream' } });
  assert.equal(get.status, 405);
  assert.equal(get.headers.get('allow'), 'POST');
  await get.text();
});

test('requires trusted identity and makes unauthorized and nonexistent areas indistinguishable', async t => {
  const { post, calls } = await setup(t);
  const missing = await post(message('tools/list'), {
    Authorization: '',
    'MCP-Session-Id': 'synthetic-session',
    'X-Groups': 'alpha-read',
  });
  assert.equal(missing.status, 401);
  assert.equal(missing.headers.get('www-authenticate'), `Bearer resource_metadata="${METADATA}"`);
  assert.equal(missing.text, '');
  assert.equal(
    (await post(message('tools/list'), { Origin: 'https://unknown.example' })).status,
    403
  );
  assert.equal((await post(message('tools/list'), { Origin: 'null' })).status, 403);

  const spoofed = await post(call(STATUS, { areaId: 'beta', groups: ['beta-read'] }));
  assert.equal(spoofed.result.error.code, -32602);
  assert.equal(calls.length, 0);

  const foreign = await post(call(STATUS, { areaId: 'beta' }), { 'X-Groups': 'beta-read' });
  const absent = await post(call(STATUS, { areaId: 'unknown' }));
  assert.equal(foreign.status, 200);
  assert.equal(absent.status, 200);
  assert.deepEqual(foreign.result, absent.result);
  assert.equal(foreign.result.result.isError, true);
  assert.doesNotMatch(foreign.text, /Synthetic denial diagnostic/);
  assert.ok(calls.every(({ principal }) => principal.groups.join() === 'alpha-read'));
});

test('validates media types, protocol headers, JSON-RPC envelopes and read tool arguments', async t => {
  const { post, calls } = await setup(t);
  assert.equal((await post(message('ping'), { Accept: 'application/json' })).status, 406);
  assert.equal(
    (await post(message('ping'), { Accept: 'application/json, text/event-stream;q=0' })).status,
    406
  );
  assert.equal((await post(message('ping'), { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await post(message('ping'), { 'Content-Encoding': 'gzip' })).status, 415);
  assert.equal(
    (await post(message('ping'), { 'MCP-Protocol-Version': 'unsupported' })).status,
    400
  );
  assert.equal((await post('{')).result.error.code, -32700);
  assert.equal((await post([message('ping')])).result.error.code, -32600);
  assert.equal((await post(message('ping', {}, null))).result.error.code, -32600);
  assert.equal((await post(message('ping', [], 1))).result.error.code, -32600);
  assert.equal((await post(message('resources/list'))).result.error.code, -32601);
  assert.equal((await post(call('zeus.shared-knowledge.publish', {}))).result.error.code, -32602);
  assert.equal(
    (await post(call(QUERY, { areaId: 'alpha', query: 'demo', limit: 51 }))).result.error.code,
    -32602
  );
  assert.equal(
    (await post({ jsonrpc: '2.0', method: 'tools/call', params: { name: QUERY } })).status,
    400
  );
  assert.equal(calls.length, 0);

  const older = await post(call(STATUS, { areaId: 'alpha' }), {
    'MCP-Protocol-Version': '2025-03-26',
  });
  assert.deepEqual(JSON.parse(older.result.result.content[0].text), {
    snapshotId: 'snapshot-alpha',
  });
  assert.equal(older.result.result.structuredContent, undefined);
});

test('enforces declared and streamed body limits before calling the service', async t => {
  const { endpoint, post, calls } = await setup(t, { maxRequestBytes: 120 });
  const oversized = 'x'.repeat(160);
  assert.equal((await post(oversized)).status, 413);
  const streamedStatus = await new Promise((resolve, reject) => {
    const req = http.request(
      endpoint,
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer synthetic-reader',
          Accept: 'application/json, text/event-stream',
          'Content-Type': 'application/json',
          'Transfer-Encoding': 'chunked',
        },
      },
      res => {
        res.resume();
        res.on('end', () => resolve(res.statusCode));
      }
    );
    req.on('error', reject);
    req.write(oversized.slice(0, 80));
    req.end(oversized.slice(80));
  });
  assert.equal(streamedStatus, 413);
  assert.equal(calls.length, 0);
});

test('refuses an authenticated principal with empty groups', async t => {
  const { post, calls } = await setup(t, {
    authenticate() {
      return { subject: 'demo-reader', groups: [] };
    },
  });
  const denied = await post(call(STATUS, { areaId: 'alpha' }));
  assert.equal(denied.status, 401);
  assert.equal(calls.length, 0);
});

test('suppresses overlong results, service failures, and authenticator exceptions', async t => {
  const { post } = await setup(t, {
    maxResponseBytes: 300,
    service: {
      query() {
        return { result: 'synthetic-large-payload'.repeat(100) };
      },
      status() {
        return { ok: false, message: 'synthetic error detail' };
      },
    },
    authenticate(req) {
      if (req.headers.authorization === 'Bearer unavailable') {
        throw new Error('synthetic auth detail');
      }
      return syntheticAuthenticator(req);
    },
  });
  const big = await post(call(QUERY, { areaId: 'alpha', query: 'demo' }));
  const failed = await post(call(STATUS, { areaId: 'alpha' }));
  assert.deepEqual(big.result, failed.result);
  assert.equal(failed.result.result.isError, true);
  assert.doesNotMatch(big.text, /synthetic-large-payload|synthetic error detail/);
  const unavailable = await post(call(STATUS, { areaId: 'alpha' }), {
    Authorization: 'Bearer unavailable',
  });
  assert.equal(unavailable.status, 401);
  assert.doesNotMatch(unavailable.text, /synthetic auth detail/);
});
