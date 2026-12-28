'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const { once } = require('node:events');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { createPilotAuthenticator } = require('../src/projectIntelligence/sharedPilotAuth');
const { createSharedPilotServer } = require('../src/projectIntelligence/sharedPilotServer');
const { probeNodeSqlite } = require('../src/projectIntelligence/store/sqliteDriver');

if (process.env.ZEUS_SHARED_KNOWLEDGE_REQUIRED === '1' && !probeNodeSqlite().available) {
  throw new Error('node:sqlite DatabaseSync is required for the shared knowledge pilot');
}

const example = require('../config/shared-knowledge-pilot.example.json');
const adminSecret = 'synthetic-introspection-a';
const mcpSecret = 'synthetic-introspection-b';

function claims(service, subject, groups) {
  return {
    active: true,
    iss: example.issuer,
    aud: example[service].resource,
    exp: Math.floor(Date.now() / 1000) + 60,
    scope: example[service].requiredScope,
    token_type: 'Bearer',
    sub: subject,
    groups,
  };
}

function simulatedIdentityProvider(tokens, observer = () => {}) {
  return async (url, options) => {
    assert.equal(url.href, example.introspectionEndpoint);
    assert.equal(options.method, 'POST');
    assert.equal(options.redirect, 'error');
    assert.ok(options.signal instanceof AbortSignal);
    observer(options);
    const token = options.body.get('token');
    const providedClient = Buffer.from(options.headers.authorization.slice(6), 'base64').toString(
      'utf8'
    );
    const clients = [
      `${example.admin.clientId}:${adminSecret}`,
      `${example.mcp.clientId}:${mcpSecret}`,
    ];
    assert.ok(clients.includes(providedClient));
    assert.equal(options.body.get('token_type_hint'), 'access_token');
    return Response.json(tokens.get(token) ?? { active: false });
  };
}

test('pilot authentication binds issuer, audience, freshness, scope, and groups to every request', async () => {
  const valid = claims('mcp', 'subject-a', ['demo-a-readers']);
  const tokens = new Map([
    ['valid', valid],
    ['inactive', { ...valid, active: false }],
    ['wrong-audience', { ...valid, aud: example.admin.resource }],
    ['wrong-issuer', { ...valid, iss: 'https://other.example.invalid' }],
    ['wrong-scope', { ...valid, scope: 'zeus.read.extra' }],
    ['expired', { ...valid, exp: 0 }],
    ['future', { ...valid, nbf: valid.exp }],
    ['no-expiry', { ...valid, exp: undefined }],
    ['wrong-kind', { ...valid, token_type: 'non-bearer' }],
    ['bad-groups', { ...valid, groups: 'demo-a-readers' }],
    ['missing-groups', { ...valid, groups: undefined }],
    ['empty-groups', { ...valid, groups: [] }],
    ['bad-subject', { ...valid, sub: 'unsupported subject' }],
  ]);
  let requests = 0;
  const authenticate = createPilotAuthenticator(
    {
      ...example.mcp,
      issuer: example.issuer,
      introspectionEndpoint: example.introspectionEndpoint,
    },
    {
      clientSecret: mcpSecret,
      fetchImpl: simulatedIdentityProvider(tokens, () => requests++),
    }
  );
  const request = token => ({
    headers: { authorization: `Bearer ${token}`, 'x-groups': 'demo-b-reviewers' },
  });
  assert.deepEqual(await authenticate(request('valid')), {
    subject: 'subject-a',
    groups: ['demo-a-readers'],
  });
  for (const token of tokens.keys()) {
    if (token !== 'valid') assert.equal(await authenticate(request(token)), null, token);
  }
  tokens.set('valid', { ...valid, active: false });
  assert.equal(await authenticate(request('valid')), null);
  assert.equal(await authenticate(request('invalid header')), null);
  assert.equal(requests, tokens.size + 1);
});

test('pilot introspection timeout fails closed', async () => {
  const authenticate = createPilotAuthenticator(
    {
      ...example.mcp,
      issuer: example.issuer,
      introspectionEndpoint: example.introspectionEndpoint,
    },
    {
      clientSecret: mcpSecret,
      fetchImpl: async (_url, options) =>
        new Promise((_resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('introspection hung')), 5000);
          options.signal.addEventListener('abort', () => {
            clearTimeout(timer);
            reject(options.signal.reason);
          });
        }),
    }
  );
  const started = Date.now();
  assert.equal(await authenticate({ headers: { authorization: 'Bearer synthetic' } }), null);
  assert.ok(Date.now() - started < 4500);
});

test('pilot refuses insecure identity endpoint or malformed claim data', async () => {
  const settings = {
    ...example.mcp,
    issuer: example.issuer,
    introspectionEndpoint: example.introspectionEndpoint,
  };
  assert.throws(
    () =>
      createPilotAuthenticator(
        { ...settings, introspectionEndpoint: 'http://example.invalid' },
        {
          clientSecret: mcpSecret,
        }
      ),
    /HTTPS/
  );
  for (const fetchImpl of [
    async () => new Response('unavailable', { status: 503 }),
    async () => new Response('broken-json'),
    async () => new Response('x'.repeat(65 * 1024)),
    async () => {
      throw new Error('simulated upstream credential failure');
    },
  ]) {
    const authenticate = createPilotAuthenticator(settings, { clientSecret: mcpSecret, fetchImpl });
    assert.equal(await authenticate({ headers: { authorization: 'Bearer synthetic' } }), null);
  }
});

test(
  'two pilot listeners enforce publication roles and isolate published MCP results',
  {
    skip: !probeNodeSqlite().available,
  },
  async t => {
    const temp = fs.realpathSync(os.tmpdir());
    const fixture = fs.mkdtempSync(path.join(temp, 'zeus-pilot-test-'));
    const root = path.join(fixture, 'knowledge');
    const config = structuredClone(example);
    for (const area of config.areas) {
      const sourcePath = path.join(fixture, area.id);
      fs.mkdirSync(sourcePath);
      fs.writeFileSync(
        path.join(sourcePath, 'DEMO.rpgle'),
        `**free\n// ${area.id.replace('-', '')}initialword\n`
      );
      area.trustedRoots[0].path = sourcePath;
      area.maxSourceUnits = 1;
    }

    const tokens = new Map([
      ['reader-a', claims('mcp', 'subject-01', ['demo-a-readers'])],
      ['reader-b', claims('mcp', 'subject-02', ['demo-b-readers'])],
      ['importer', claims('admin', 'subject-03', ['demo-a-importers', 'demo-b-importers'])],
      ['reviewer-a', claims('admin', 'subject-04', ['demo-a-reviewers'])],
      ['reviewer-b', claims('admin', 'subject-05', ['demo-b-reviewers'])],
      ['admin-audience-reader', claims('admin', 'subject-06', ['demo-a-readers'])],
    ]);
    const upstream = simulatedIdentityProvider(tokens);
    const servers = [];
    t.after(async () => {
      await Promise.all(
        servers.map(
          server =>
            new Promise((resolve, reject) => {
              server.close(err => (err ? reject(err) : resolve()));
            })
        )
      );
      const resolved = fs.realpathSync(fixture);
      if (
        path.dirname(resolved) === temp &&
        path.basename(resolved).startsWith('zeus-pilot-test-')
      ) {
        fs.rmSync(resolved, { recursive: true, force: true });
      }
    });

    async function listen(mode, clientSecret) {
      const server = createSharedPilotServer({
        mode,
        clientSecret,
        config,
        root,
        fetchImpl: upstream,
      });
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      servers.push(server);
      return `http://127.0.0.1:${server.address().port}`;
    }

    const admin = await listen('admin', adminSecret);
    const mcp = await listen('mcp', mcpSecret);
    for (const endpoint of [admin, mcp]) {
      assert.equal((await fetch(`${endpoint}/healthz`)).status, 200);
    }
    const metadata = await fetch(`${mcp}/.well-known/oauth-protected-resource/mcp`);
    assert.deepEqual(await metadata.json(), {
      resource: example.mcp.resource,
      authorization_servers: [example.issuer],
      scopes_supported: ['zeus.read'],
      bearer_methods_supported: ['header'],
    });

    async function manage(operation, token, body, origin) {
      const response = await fetch(`${admin}/admin/${operation}`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
          ...(origin === undefined ? {} : { origin }),
        },
        body: JSON.stringify(body),
      });
      return { status: response.status, ...(await response.json()) };
    }

    async function callMcp(token, name, args) {
      return fetch(`${mcp}/mcp`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
          'mcp-protocol-version': '2025-11-25',
          accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name, arguments: args },
        }),
      });
    }

    async function search(token, areaId, query) {
      const response = await callMcp(token, 'zeus.shared-knowledge.query', { areaId, query });
      assert.equal(response.status, 200);
      return (await response.json()).result;
    }

    const unauthorized = await callMcp('importer', 'zeus.shared-knowledge.status', {
      areaId: 'demo-a',
    });
    assert.equal(unauthorized.status, 401);
    assert.match(unauthorized.headers.get('www-authenticate'), /resource_metadata=/);
    assert.equal((await fetch(`${mcp}/admin/publish`, { method: 'POST' })).status, 404);
    assert.equal((await fetch(`${admin}/mcp`, { method: 'POST' })).status, 404);
    const unapproved = await callMcp('reader-a', 'zeus.shared-knowledge.status', {
      areaId: 'demo-a',
    });
    assert.deepEqual((await unapproved.json()).result.structuredContent, { release: null });
    assert.equal(
      (await manage('prepare', 'importer', { areaId: 'demo-a', root: 'unexpected' })).status,
      400
    );
    assert.equal(
      (await manage('prepare', 'importer', { areaId: 'demo-a' }, 'https://unknown.example.invalid'))
        .status,
      403
    );
    assert.equal(
      (await manage('prepare', 'importer', { areaId: 'x'.repeat(17 * 1024) })).status,
      413
    );

    async function prepare(areaId) {
      const prepared = await manage('prepare', 'importer', { areaId });
      assert.equal(prepared.status, 200);
      const candidate = prepared.result;
      return {
        areaId,
        candidateId: candidate.candidateId,
        expectedReleaseId: candidate.baseReleaseId,
        sourceInventoryHash: candidate.sourceInventoryHash,
      };
    }

    const candidateA = await prepare('demo-a');
    assert.equal((await manage('publish', 'importer', candidateA)).status, 403);
    assert.equal((await manage('publish', 'reviewer-b', candidateA)).status, 403);
    assert.equal((await manage('publish', 'admin-audience-reader', candidateA)).status, 403);
    assert.equal((await manage('publish', 'reader-a', candidateA)).status, 401);
    assert.equal((await manage('publish', 'reviewer-a', candidateA)).status, 409);
    assert.equal(
      (
        await manage('review', 'reviewer-a', {
          areaId: 'demo-a',
          candidateId: candidateA.candidateId,
        })
      ).status,
      200
    );
    const released = await manage('publish', 'reviewer-a', candidateA);
    assert.equal(released.status, 200);
    const candidateB = await prepare('demo-b');
    assert.equal(
      (
        await manage('review', 'reviewer-b', {
          areaId: 'demo-b',
          candidateId: candidateB.candidateId,
        })
      ).status,
      200
    );
    const other = await manage('publish', 'reviewer-b', candidateB);
    assert.equal(other.status, 200);
    assert.equal((await manage('publish', 'reviewer-a', candidateA)).status, 409);

    const visible = await search('reader-a', 'demo-a', 'demoainitialword');
    assert.equal(visible.structuredContent.releaseId, released.result.releaseId);
    assert.ok(visible.structuredContent.totalMatched > 0);
    assert.ok(
      (await search('reader-b', 'demo-b', 'demobinitialword')).structuredContent.totalMatched > 0
    );
    assert.deepEqual(
      await search('reader-a', 'demo-b', 'demobinitialword'),
      await search('reader-a', 'unknown', 'demobinitialword')
    );
    assert.equal((await search('reader-a', 'demo-b', 'demobinitialword')).isError, true);

    fs.writeFileSync(path.join(config.areas[0].trustedRoots[0].path, 'EXTRA.rpgle'), '**free\n');
    assert.equal((await manage('prepare', 'importer', { areaId: 'demo-a' })).status, 403);
    assert.equal(
      (await search('reader-a', 'demo-a', 'demoainitialword')).structuredContent.releaseId,
      released.result.releaseId
    );
    const history = await manage('history', 'reviewer-a', { areaId: 'demo-a' });
    assert.equal(history.result.length, 1);
    assert.equal(history.result[0].publishedBy, 'subject-04');

    const source = config.areas[0].trustedRoots[0].path;
    fs.unlinkSync(path.join(source, 'EXTRA.rpgle'));
    fs.writeFileSync(path.join(source, 'DEMO.rpgle'), '**free\n// updatedreleaseword\n');
    const secondCandidate = await prepare('demo-a');
    assert.equal(
      (
        await manage('review', 'reviewer-a', {
          areaId: 'demo-a',
          candidateId: secondCandidate.candidateId,
        })
      ).status,
      200
    );
    const second = await manage('publish', 'reviewer-a', secondCandidate);
    assert.equal(second.status, 200);
    assert.ok(
      (await search('reader-a', 'demo-a', 'updatedreleaseword')).structuredContent.totalMatched > 0
    );
    const restore = {
      areaId: 'demo-a',
      releaseId: released.result.releaseId,
      expectedReleaseId: second.result.releaseId,
    };
    assert.equal((await manage('restore', 'reviewer-b', restore)).status, 403);
    assert.equal(
      (
        await manage('restore', 'reviewer-a', {
          ...restore,
          expectedReleaseId: released.result.releaseId,
        })
      ).status,
      409
    );
    const restored = await manage('restore', 'reviewer-a', restore);
    assert.equal(restored.status, 200);
    assert.notEqual(restored.result.releaseId, released.result.releaseId);
    assert.equal(restored.result.snapshotId, released.result.snapshotId);
    assert.ok(
      (await search('reader-a', 'demo-a', 'demoainitialword')).structuredContent.totalMatched > 0
    );
    const events = await manage('history', 'reviewer-a', { areaId: 'demo-a' });
    assert.equal(events.result.length, 3);
    assert.equal(events.result[0].restoredFromReleaseId, released.result.releaseId);
  }
);
