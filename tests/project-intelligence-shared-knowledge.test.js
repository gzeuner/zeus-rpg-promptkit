'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { once } = require('node:events');
const test = require('node:test');
const {
  openSharedKnowledge,
  probeNodeSqlite,
  REASON_CODES,
} = require('../src/projectIntelligence');
const {
  indexPaths,
  resolveSnapshotIndexDir,
} = require('../src/projectIntelligence/search/fileIndexStore');
const { createSharedKnowledgeHttpHandler } = require('../src/mcp/sharedKnowledgeHttp');

const readerAlpha = { subject: 'subject-01', groups: ['alpha-read'] };
const readerBeta = { subject: 'subject-02', groups: ['beta-read'] };
const importer = { subject: 'subject-03', groups: ['alpha-prepare', 'beta-prepare'] };
const reviewer = { subject: 'subject-04', groups: ['alpha-publish', 'beta-publish'] };
const reviewerBeta = { subject: 'subject-05', groups: ['beta-publish'] };
if (process.env.ZEUS_SHARED_KNOWLEDGE_REQUIRED === '1' && !probeNodeSqlite().available) {
  throw new Error('node:sqlite DatabaseSync is required for the shared knowledge pilot');
}
const withSqlite = { skip: !probeNodeSqlite().available };

function fixture(t) {
  const tmp = fs.realpathSync(os.tmpdir());
  const base = fs.mkdtempSync(path.join(tmp, 'zeus-shared-test-'));
  const services = [];
  t.after(() => {
    for (const service of services.reverse()) service.close();
    const resolved = fs.realpathSync(base);
    if (path.dirname(resolved) === tmp && path.basename(resolved).startsWith('zeus-shared-test-')) {
      fs.rmSync(resolved, { recursive: true, force: true });
    }
  });
  const root = path.join(base, 'knowledge');
  const areas = ['alpha', 'beta'].map(id => {
    const sources = path.join(base, id);
    fs.mkdirSync(sources);
    fs.writeFileSync(path.join(sources, 'DEMO.rpgle'), `**free\n// ${id}exampleword\n`);
    return {
      id,
      trustedRoots: [{ rootId: 'demo-source', path: sources }],
      maxSourceUnits: 1,
      groups: {
        read: [`${id}-read`],
        prepare: [`${id}-prepare`],
        publish: [`${id}-publish`],
      },
    };
  });
  const open = readOnly => {
    const service = openSharedKnowledge({ root, areas, readOnly });
    services.push(service);
    return service;
  };
  const writer = open(false);

  function approve(areaId, candidate) {
    writer.review(reviewer, { areaId, candidateId: candidate.candidateId });
    return writer.publish(reviewer, {
      areaId,
      candidateId: candidate.candidateId,
      expectedReleaseId: candidate.baseReleaseId,
      sourceInventoryHash: candidate.sourceInventoryHash,
    });
  }

  function setSource(id, word, name = 'DEMO.rpgle') {
    fs.writeFileSync(path.join(base, id, name), `**free\n// ${word}\n`);
  }
  return { root, writer, open, approve, setSource };
}

test(
  'shared knowledge restricts preparation, review, publication, and reading by area',
  withSqlite,
  t => {
    const { writer, open, approve } = fixture(t);
    const reader = open(true);
    const a = writer.prepare(importer, { areaId: 'alpha' });
    const b = writer.prepare(importer, { areaId: 'beta' });
    assert.equal(reader.status(readerAlpha, { areaId: 'alpha' }), null);
    assert.throws(() => reader.query(readerAlpha, { areaId: 'alpha', query: 'demo' }), {
      reasonCode: REASON_CODES.SNAPSHOT_NOT_CURRENT,
    });

    const confirm = {
      areaId: 'alpha',
      candidateId: a.candidateId,
      expectedReleaseId: null,
      sourceInventoryHash: a.sourceInventoryHash,
    };
    for (const actor of [readerAlpha, importer, reviewerBeta]) {
      assert.throws(() => writer.publish(actor, confirm), {
        reasonCode: REASON_CODES.POLICY_DENIED,
      });
    }
    assert.throws(() => reader.publish(reviewer, confirm), {
      reasonCode: REASON_CODES.POLICY_DENIED,
    });
    assert.throws(() => writer.prepare(readerAlpha, { areaId: 'alpha' }), {
      reasonCode: REASON_CODES.POLICY_DENIED,
    });
    assert.throws(() => writer.review(reviewer, { areaId: 'alpha', candidateId: b.candidateId }), {
      reasonCode: REASON_CODES.SNAPSHOT_NOT_FOUND,
    });

    assert.throws(() => writer.publish(reviewer, confirm), {
      reasonCode: REASON_CODES.PUBLISH_INCOMPLETE,
    });
    const review = writer.review(reviewer, {
      areaId: 'alpha',
      candidateId: a.candidateId,
    });
    assert.equal(review.baseReleaseId, null);
    assert.deepEqual(review.added, [{ rootId: 'demo-source', relativePath: 'DEMO.rpgle' }]);
    assert.throws(
      () => writer.publish(reviewer, { ...confirm, sourceInventoryHash: 'unreviewed' }),
      {
        reasonCode: REASON_CODES.PUBLISH_INCOMPLETE,
      }
    );

    const releaseA = writer.publish(reviewer, confirm);
    approve('beta', b);
    const reopened = open(true);
    for (const client of [reader, reopened]) {
      const found = client.query(readerAlpha, { areaId: 'alpha', query: 'alphaexampleword' });
      assert.equal(found.releaseId, releaseA.releaseId);
      assert.ok(found.totalMatched > 0);
      assert.equal(
        client.query(readerAlpha, { areaId: 'alpha', query: 'betaexampleword' }).totalMatched,
        0
      );
      for (const areaId of ['beta', 'unknown']) {
        assert.throws(() => client.query(readerAlpha, { areaId, query: 'betaexampleword' }), {
          reasonCode: REASON_CODES.POLICY_DENIED,
          message: 'Knowledge area access denied',
        });
      }
    }
    assert.ok(
      reopened.query(readerBeta, { areaId: 'beta', query: 'betaexampleword' }).totalMatched > 0
    );
    const [record] = writer.history(reviewer, { areaId: 'alpha' });
    assert.equal(record.publishedBy, reviewer.subject);
    assert.equal(record.releaseId, releaseA.releaseId);
    assert.equal(record.previousReleaseId, null);
  }
);

test(
  'authenticated MCP clients can only query released data in their assigned area',
  withSqlite,
  async t => {
    const { writer, open, approve } = fixture(t);
    const a = approve('alpha', writer.prepare(importer, { areaId: 'alpha' }));
    approve('beta', writer.prepare(importer, { areaId: 'beta' }));
    const handler = createSharedKnowledgeHttpHandler({
      service: open(true),
      authenticate(req) {
        return new Map([
          ['Bearer demo-alpha', readerAlpha],
          ['Bearer demo-beta', readerBeta],
        ]).get(req.headers.authorization);
      },
    });
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(
      () => new Promise((resolve, reject) => server.close(err => (err ? reject(err) : resolve())))
    );
    const endpoint = `http://127.0.0.1:${server.address().port}/mcp`;

    async function searchAs(token, areaId, query) {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'mcp-protocol-version': '2025-11-25',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          method: 'tools/call',
          id: 1,
          params: { name: 'zeus.shared-knowledge.query', arguments: { areaId, query } },
        }),
      });
      assert.equal(response.status, 200);
      return (await response.json()).result;
    }

    const own = await searchAs('demo-alpha', 'alpha', 'alphaexampleword');
    assert.equal(own.structuredContent.releaseId, a.releaseId);
    assert.ok(own.structuredContent.totalMatched > 0);
    const denied = await searchAs('demo-alpha', 'beta', 'betaexampleword');
    assert.equal(denied.isError, true);
    assert.deepEqual(denied, await searchAs('demo-alpha', 'unknown', 'betaexampleword'));
    const allowed = await searchAs('demo-beta', 'beta', 'betaexampleword');
    assert.ok(allowed.structuredContent.totalMatched > 0);
  }
);

test(
  'a failed import or corrupt candidate preserves the old release and stale approval cannot win',
  withSqlite,
  t => {
    const { root, writer, open, approve, setSource } = fixture(t);
    const old = approve('alpha', writer.prepare(importer, { areaId: 'alpha' }));
    const client = open(true);
    const oldQuery = { areaId: 'alpha', query: 'alphaexampleword' };
    const previousDirectories = fs.readdirSync(path.join(root, 'areas', 'alpha'));
    setSource('alpha', 'oversizerevision', 'EXTRA.rpgle');
    assert.throws(() => writer.prepare(importer, { areaId: 'alpha' }), {
      reasonCode: REASON_CODES.POLICY_DENIED,
    });
    assert.deepEqual(fs.readdirSync(path.join(root, 'areas', 'alpha')), previousDirectories);
    assert.equal(client.query(readerAlpha, oldQuery).releaseId, old.releaseId);

    fs.unlinkSync(path.join(root, '..', 'alpha', 'EXTRA.rpgle'));
    setSource('alpha', 'candidateword');
    const corrupt = writer.prepare(importer, { areaId: 'alpha' });
    const corruptDir = resolveSnapshotIndexDir(
      path.join(root, 'areas', 'alpha', corrupt.candidateId),
      corrupt.snapshotId
    );
    fs.writeFileSync(indexPaths(corruptDir).docs, '[]');
    assert.throws(() => approve('alpha', corrupt), { reasonCode: REASON_CODES.INDEX_CORRUPT });
    assert.ok(client.query(readerAlpha, oldQuery).totalMatched > 0);

    const first = writer.prepare(importer, { areaId: 'alpha' });
    setSource('alpha', 'differentcandidateword');
    const second = writer.prepare(importer, { areaId: 'alpha' });
    assert.equal(second.baseReleaseId, first.baseReleaseId);
    assert.equal(
      writer.review(reviewer, { areaId: 'alpha', candidateId: first.candidateId }).counts.changed,
      1
    );
    const next = approve('alpha', first);
    assert.throws(() => approve('alpha', second), {
      reasonCode: REASON_CODES.CURRENT_POINTER_MISMATCH,
    });
    assert.equal(client.status(readerAlpha, { areaId: 'alpha' }).releaseId, next.releaseId);
    assert.equal(client.query(readerAlpha, oldQuery).totalMatched, 0);
    assert.ok(
      client.query(readerAlpha, { areaId: 'alpha', query: 'candidateword' }).totalMatched > 0
    );
    assert.equal(writer.history(reviewer, { areaId: 'alpha' }).length, 2);

    const restore = {
      areaId: 'alpha',
      releaseId: old.releaseId,
      expectedReleaseId: next.releaseId,
    };
    assert.throws(() => writer.restore(readerAlpha, restore), {
      reasonCode: REASON_CODES.POLICY_DENIED,
    });
    const restored = writer.restore(reviewer, restore);
    assert.notEqual(restored.releaseId, old.releaseId);
    assert.equal(restored.snapshotId, old.snapshotId);
    assert.ok(client.query(readerAlpha, oldQuery).totalMatched > 0);
    assert.equal(
      writer.history(reviewer, { areaId: 'alpha' })[0].restoredFromReleaseId,
      old.releaseId
    );
  }
);
