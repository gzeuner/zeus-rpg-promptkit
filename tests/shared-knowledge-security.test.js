'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const {
  openSharedKnowledge,
  probeNodeSqlite,
  REASON_CODES,
} = require('../src/projectIntelligence');

const reader = { subject: 'subject-01', groups: ['alpha-read'] };
const importer = { subject: 'subject-03', groups: ['alpha-prepare'] };
const reviewer = { subject: 'subject-04', groups: ['alpha-publish'] };
const dual = { subject: 'subject-06', groups: ['alpha-prepare', 'alpha-publish'] };

function requireSqlite() {
  if (!probeNodeSqlite().available) {
    throw new Error('node:sqlite DatabaseSync is required for shared knowledge security tests');
  }
}

function fixture(t, { fourEyes = true } = {}) {
  requireSqlite();
  const tmp = fs.realpathSync(os.tmpdir());
  const base = fs.mkdtempSync(path.join(tmp, 'zeus-shared-sec-'));
  const services = [];
  t.after(() => {
    for (const service of services.reverse()) service.close();
    const resolved = fs.realpathSync(base);
    if (path.dirname(resolved) === tmp && path.basename(resolved).startsWith('zeus-shared-sec-')) {
      fs.rmSync(resolved, { recursive: true, force: true });
    }
  });
  function track(service) {
    services.push(service);
    return service;
  }
  const sources = path.join(base, 'alpha');
  fs.mkdirSync(sources);
  fs.writeFileSync(path.join(sources, 'DEMO.rpgle'), '**free\n// alphaexampleword\n');
  const beta = path.join(base, 'beta');
  fs.mkdirSync(beta);
  fs.writeFileSync(path.join(beta, 'DEMO.rpgle'), '**free\n// betaexampleword\n');
  const areas = [
    {
      id: 'alpha',
      trustedRoots: [{ rootId: 'demo-source', path: sources }],
      maxSourceUnits: 4,
      groups: { read: ['alpha-read'], prepare: ['alpha-prepare'], publish: ['alpha-publish'] },
    },
    {
      id: 'beta',
      trustedRoots: [{ rootId: 'demo-source', path: beta }],
      maxSourceUnits: 4,
      groups: { read: ['beta-read'], prepare: ['beta-prepare'], publish: ['beta-publish'] },
    },
  ];
  const root = path.join(base, 'knowledge');
  const writer = track(openSharedKnowledge({ root, areas, readOnly: false, fourEyes }));
  return { base, root, writer, areas, track };
}

test('publish without a bound review is refused and leaves the active release unchanged', t => {
  const { writer } = fixture(t);
  const candidate = writer.prepare(importer, { areaId: 'alpha' });
  assert.throws(
    () =>
      writer.publish(reviewer, {
        areaId: 'alpha',
        candidateId: candidate.candidateId,
        expectedReleaseId: null,
        sourceInventoryHash: candidate.sourceInventoryHash,
      }),
    { reasonCode: REASON_CODES.PUBLISH_INCOMPLETE }
  );
  assert.equal(writer.status(reader, { areaId: 'alpha' }), null);
});

test('review is bound to the candidate inventory hash and stale candidates cannot publish', t => {
  const { writer, areas } = fixture(t);
  const first = writer.prepare(importer, { areaId: 'alpha' });
  const reviewed = writer.review(reviewer, { areaId: 'alpha', candidateId: first.candidateId });
  assert.equal(reviewed.sourceInventoryHash, first.sourceInventoryHash);
  assert.equal(reviewed.reviewedBy, reviewer.subject);
  const published = writer.publish(reviewer, {
    areaId: 'alpha',
    candidateId: first.candidateId,
    expectedReleaseId: null,
    sourceInventoryHash: first.sourceInventoryHash,
  });
  assert.equal(published.sourceInventoryHash, first.sourceInventoryHash);

  fs.writeFileSync(
    path.join(areas[0].trustedRoots[0].path, 'DEMO.rpgle'),
    '**free\n// nextcandidateword\n'
  );
  const stale = writer.prepare(importer, { areaId: 'alpha' });
  writer.review(reviewer, { areaId: 'alpha', candidateId: stale.candidateId });
  const replacement = writer.prepare(importer, { areaId: 'alpha' });
  writer.review(reviewer, { areaId: 'alpha', candidateId: replacement.candidateId });
  writer.publish(reviewer, {
    areaId: 'alpha',
    candidateId: replacement.candidateId,
    expectedReleaseId: published.releaseId,
    sourceInventoryHash: replacement.sourceInventoryHash,
  });
  assert.throws(
    () =>
      writer.publish(reviewer, {
        areaId: 'alpha',
        candidateId: stale.candidateId,
        expectedReleaseId: published.releaseId,
        sourceInventoryHash: stale.sourceInventoryHash,
      }),
    { reasonCode: REASON_CODES.CURRENT_POINTER_MISMATCH }
  );
});

test('a failed review diff cannot authorize publication or write a review audit event', t => {
  const { root, writer, areas } = fixture(t);
  const first = writer.prepare(importer, { areaId: 'alpha' });
  writer.review(reviewer, { areaId: 'alpha', candidateId: first.candidateId });
  const released = writer.publish(reviewer, {
    areaId: 'alpha',
    candidateId: first.candidateId,
    expectedReleaseId: null,
    sourceInventoryHash: first.sourceInventoryHash,
  });
  fs.writeFileSync(
    path.join(areas[0].trustedRoots[0].path, 'DEMO.rpgle'),
    '**free\n// changedcandidateword\n'
  );
  const next = writer.prepare(importer, { areaId: 'alpha' });
  const baseDirectory = path.join(root, 'areas', 'alpha', first.candidateId);
  const unavailableDirectory = `${baseDirectory}-unavailable`;
  const review = { areaId: 'alpha', candidateId: next.candidateId };
  const publish = {
    ...review,
    expectedReleaseId: released.releaseId,
    sourceInventoryHash: next.sourceInventoryHash,
  };
  fs.renameSync(baseDirectory, unavailableDirectory);
  try {
    assert.throws(() => writer.review(reviewer, review), {
      reasonCode: REASON_CODES.STORE_UNAVAILABLE,
    });
  } finally {
    fs.renameSync(unavailableDirectory, baseDirectory);
  }
  assert.equal(writer.status(reader, { areaId: 'alpha' }).releaseId, released.releaseId);
  assert.throws(() => writer.publish(reviewer, publish), {
    reasonCode: REASON_CODES.PUBLISH_INCOMPLETE,
  });
  assert.ok(
    !writer
      .audit(reviewer, { areaId: 'alpha' })
      .some(event => event.action === 'review' && event.candidateId === next.candidateId)
  );
  const reviewed = writer.review(reviewer, review);
  assert.equal(reviewed.counts.changed, 1);
  assert.equal(reviewed.sourceInventoryHash, next.sourceInventoryHash);
  assert.ok(writer.publish(reviewer, publish).releaseId);
});

test('four-eyes refuses the same identity for prepare and publish', t => {
  const { writer } = fixture(t);
  const candidate = writer.prepare(dual, { areaId: 'alpha' });
  writer.review(dual, { areaId: 'alpha', candidateId: candidate.candidateId });
  assert.throws(
    () =>
      writer.publish(dual, {
        areaId: 'alpha',
        candidateId: candidate.candidateId,
        expectedReleaseId: null,
        sourceInventoryHash: candidate.sourceInventoryHash,
      }),
    { reasonCode: REASON_CODES.POLICY_DENIED }
  );
});

test('foreign candidates, missing groups, and symlink roots fail closed', t => {
  const { base, root, writer, areas } = fixture(t);
  const alpha = writer.prepare(importer, { areaId: 'alpha' });
  assert.throws(() => writer.review(reviewer, { areaId: 'beta', candidateId: alpha.candidateId }), {
    reasonCode: REASON_CODES.POLICY_DENIED,
  });
  const betaReviewer = { subject: 'subject-05', groups: ['beta-publish'] };
  assert.throws(
    () => writer.review(betaReviewer, { areaId: 'beta', candidateId: alpha.candidateId }),
    { reasonCode: REASON_CODES.SNAPSHOT_NOT_FOUND }
  );
  assert.throws(() => writer.status({ subject: 'subject-01', groups: [] }, { areaId: 'alpha' }), {
    reasonCode: REASON_CODES.POLICY_DENIED,
  });
  assert.throws(() => writer.prepare({ subject: 'subject-03' }, { areaId: 'alpha' }), {
    reasonCode: REASON_CODES.POLICY_DENIED,
  });

  const link = path.join(base, 'knowledge-link');
  fs.symlinkSync(root, link);
  assert.throws(() => openSharedKnowledge({ root: link, areas, readOnly: true }), {
    reasonCode: REASON_CODES.PATH_UNSAFE,
  });
});

test('concurrent publishes with the same expected release leave one winner', t => {
  const { writer, root, areas, track } = fixture(t);
  const first = writer.prepare(importer, { areaId: 'alpha' });
  writer.review(reviewer, { areaId: 'alpha', candidateId: first.candidateId });
  const released = writer.publish(reviewer, {
    areaId: 'alpha',
    candidateId: first.candidateId,
    expectedReleaseId: null,
    sourceInventoryHash: first.sourceInventoryHash,
  });

  const left = writer.prepare(importer, { areaId: 'alpha' });
  const right = writer.prepare(importer, { areaId: 'alpha' });
  writer.review(reviewer, { areaId: 'alpha', candidateId: left.candidateId });
  writer.review(reviewer, { areaId: 'alpha', candidateId: right.candidateId });

  const other = track(openSharedKnowledge({ root, areas, readOnly: false, fourEyes: true }));
  const outcomes = [];
  for (const [service, candidate] of [
    [writer, left],
    [other, right],
  ]) {
    try {
      outcomes.push(
        service.publish(reviewer, {
          areaId: 'alpha',
          candidateId: candidate.candidateId,
          expectedReleaseId: released.releaseId,
          sourceInventoryHash: candidate.sourceInventoryHash,
        })
      );
    } catch (err) {
      outcomes.push(err);
    }
  }
  const wins = outcomes.filter(item => item && item.releaseId);
  const losses = outcomes.filter(item => item && item.reasonCode);
  assert.equal(wins.length, 1);
  assert.equal(losses.length, 1);
  assert.equal(losses[0].reasonCode, REASON_CODES.CURRENT_POINTER_MISMATCH);
  assert.equal(writer.history(reviewer, { areaId: 'alpha' }).length, 2);
});

test('a read-only process can query after the registry directory is not writable', t => {
  const { root, writer, areas } = fixture(t);
  const candidate = writer.prepare(importer, { areaId: 'alpha' });
  writer.review(reviewer, { areaId: 'alpha', candidateId: candidate.candidateId });
  writer.publish(reviewer, {
    areaId: 'alpha',
    candidateId: candidate.candidateId,
    expectedReleaseId: null,
    sourceInventoryHash: candidate.sourceInventoryHash,
  });
  writer.close();
  t.after(() => {
    try {
      fs.chmodSync(root, 0o755);
    } catch {
      // fixture cleanup restores the temporary tree
    }
  });
  const probe = path.join(root, 'write-probe');
  fs.chmodSync(root, 0o555);
  let writable = true;
  try {
    fs.writeFileSync(probe, 'x');
    fs.unlinkSync(probe);
  } catch {
    writable = false;
  }
  if (writable) {
    fs.chmodSync(root, 0o755);
    t.skip('directory mode did not become read-only on this platform');
    return;
  }
  const reader = openSharedKnowledge({ root, areas, readOnly: true });
  try {
    const found = reader.query(
      { subject: 'subject-01', groups: ['alpha-read'] },
      { areaId: 'alpha', query: 'alphaexampleword' }
    );
    assert.ok(found.totalMatched > 0);
  } finally {
    reader.close();
    fs.chmodSync(root, 0o755);
  }
});

test('restore is authorized, audited, and keeps prior releases readable', t => {
  const { writer, areas } = fixture(t);
  const first = writer.prepare(importer, { areaId: 'alpha' });
  writer.review(reviewer, { areaId: 'alpha', candidateId: first.candidateId });
  const original = writer.publish(reviewer, {
    areaId: 'alpha',
    candidateId: first.candidateId,
    expectedReleaseId: null,
    sourceInventoryHash: first.sourceInventoryHash,
  });
  fs.writeFileSync(
    path.join(areas[0].trustedRoots[0].path, 'DEMO.rpgle'),
    '**free\n// updatedreleaseword\n'
  );
  const second = writer.prepare(importer, { areaId: 'alpha' });
  writer.review(reviewer, { areaId: 'alpha', candidateId: second.candidateId });
  const next = writer.publish(reviewer, {
    areaId: 'alpha',
    candidateId: second.candidateId,
    expectedReleaseId: original.releaseId,
    sourceInventoryHash: second.sourceInventoryHash,
  });
  assert.throws(
    () =>
      writer.restore(reader, {
        areaId: 'alpha',
        releaseId: original.releaseId,
        expectedReleaseId: next.releaseId,
      }),
    { reasonCode: REASON_CODES.POLICY_DENIED }
  );
  const restored = writer.restore(reviewer, {
    areaId: 'alpha',
    releaseId: original.releaseId,
    expectedReleaseId: next.releaseId,
  });
  assert.equal(restored.snapshotId, original.snapshotId);
  const events = writer.audit(reviewer, { areaId: 'alpha' });
  assert.ok(events.some(event => event.action === 'prepare'));
  assert.ok(events.some(event => event.action === 'review'));
  assert.ok(events.some(event => event.action === 'publish'));
  assert.ok(events.some(event => event.action === 'restore' && event.actor === reviewer.subject));
});
