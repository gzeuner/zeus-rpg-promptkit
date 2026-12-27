'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const {
  createProjectRetriever,
  createSnapshotEngine,
  REASON_CODES,
  probeNodeSqlite,
} = require('../src/projectIntelligence');
const { createSearchProvider } = require('../src/projectIntelligence/search/searchProvider');

const HAS_SQLITE = probeNodeSqlite().available;

function tempRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'publication-guard-'));
}

function writeSource(root, name, body) {
  const sourceDir = path.join(root, 'sources');
  fs.mkdirSync(sourceDir, { recursive: true });
  fs.writeFileSync(path.join(sourceDir, name), body, 'utf8');
  return sourceDir;
}

for (const initialLayout of ['legacy', 'snapshot']) {
  test(
    `index failure preserves the current snapshot with a ${initialLayout} index`,
    { skip: !HAS_SQLITE },
    () => {
      const root = tempRoot();
      const knowledgeRoot = path.join(root, 'knowledge');
      const sourceDir = writeSource(root, 'unit-a.rpgle', '**free\n// unit-a\n');
      let writeLegacy = initialLayout === 'legacy';
      let failRebuild;
      let originalSnapshotId;

      function openRetriever() {
        return createProjectRetriever({ knowledgeRoot, projectId: 'knowledge-001' });
      }

      function assertOriginalSearch(retriever) {
        const original = retriever.retrieve({ query: 'unit-a' });
        assert.equal(original.snapshotId, originalSnapshotId);
        assert.ok(original.hits.length > 0);
        assert.equal(retriever.retrieve({ query: 'newcandidateword' }).hits.length, 0);
      }

      const searchProviderFactory = options => {
        const provider = createSearchProvider(
          writeLegacy ? { ...options, indexDir: path.join(knowledgeRoot, 'lucene') } : options
        );
        const rebuild = provider.rebuild;
        provider.rebuild = (docs, settings) => {
          if (failRebuild === 'before-write') throw new Error('simulated search rebuild failure');
          const result = rebuild(docs, settings);
          if (failRebuild === 'after-write') {
            const concurrent = openRetriever();
            try {
              assertOriginalSearch(concurrent);
            } finally {
              concurrent.close();
            }
            throw new Error('simulated search rebuild failure');
          }
          return result;
        };
        return provider;
      };

      const engine = createSnapshotEngine({
        knowledgeRoot,
        projectId: 'knowledge-001',
        trustedRoots: [{ rootId: 'root-001', path: sourceDir }],
        searchProviderFactory,
      });

      let reader;
      try {
        const first = engine.fullRebuild();
        originalSnapshotId = first.snapshot.snapshotId;
        reader = openRetriever();
        assertOriginalSearch(reader);
        writeLegacy = false;
        writeSource(root, 'unit-a.rpgle', '**free\n// newcandidateword\n');

        for (const phase of ['before-write', 'after-write']) {
          failRebuild = phase;
          assert.throws(() => engine.incrementalUpdate(), {
            reasonCode: REASON_CODES.PUBLISH_INCOMPLETE,
            details: { message: 'simulated search rebuild failure' },
          });
          assert.equal(engine.getCurrentSnapshot().snapshotId, originalSnapshotId);
          assert.equal(engine.inspectFreshness().status, 'stale');
          assertOriginalSearch(reader);
          const reopened = openRetriever();
          try {
            assertOriginalSearch(reopened);
          } finally {
            reopened.close();
          }
        }

        failRebuild = undefined;
        const next = engine.incrementalUpdate();
        assert.equal(next.published, true);
        assert.notEqual(next.snapshot.snapshotId, originalSnapshotId);
        assert.equal(engine.inspectFreshness().status, 'fresh');

        const refreshed = reader.retrieve({ query: 'newcandidateword' });
        assert.equal(refreshed.snapshotId, next.snapshot.snapshotId);
        assert.ok(refreshed.hits.length > 0);

        const search = createSearchProvider({
          knowledgeRoot,
          projectId: 'knowledge-001',
        });
        assert.equal(search.getStatus().snapshotId, next.snapshot.snapshotId);
        search.markCorruptAndRequireRebuild('simulated index corruption');
        search.close();
        const rebuilt = engine.fullRebuild();
        assert.equal(rebuilt.mode, 'index-repair');
        assert.equal(rebuilt.snapshot.snapshotId, next.snapshot.snapshotId);
      } finally {
        reader?.close();
        engine.close();
        fs.rmSync(root, { recursive: true, force: true });
      }
    }
  );
}
