'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { createSnapshotEngine } = require('./engine/snapshotEngine');
const { planInventoryDiff } = require('./engine/diffPlanner');
const { createProjectRetriever } = require('./retrieval/retriever');
const { openProjectKnowledgeStore } = require('./store/createStore');
const { openSqliteDatabase } = require('./store/sqliteDriver');
const { loadIndexFiles, resolveSnapshotIndexDir } = require('./search/fileIndexStore');
const { fail, REASON_CODES } = require('./store/errors');

const AREA_ID = /^[a-z][a-z0-9-]{0,62}$/;
const RECORD_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const SUBJECT_ID = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/;
const HASH = /^[a-f0-9]{64}$/;
const ACTIONS = ['read', 'prepare', 'publish'];

const SCHEMA = `
CREATE TABLE IF NOT EXISTS candidate (
  area_id TEXT NOT NULL,
  candidate_id TEXT NOT NULL,
  snapshot_id TEXT NOT NULL,
  inventory_hash TEXT NOT NULL,
  base_release_id TEXT,
  prepared_by TEXT NOT NULL,
  prepared_at TEXT NOT NULL,
  reviewed_by TEXT,
  reviewed_at TEXT,
  review_inventory_hash TEXT,
  PRIMARY KEY (area_id, candidate_id)
);
CREATE TABLE IF NOT EXISTS knowledge_release (
  area_id TEXT NOT NULL,
  release_id TEXT NOT NULL,
  candidate_id TEXT NOT NULL,
  previous_release_id TEXT,
  restored_from_release_id TEXT,
  published_by TEXT NOT NULL,
  published_at TEXT NOT NULL,
  PRIMARY KEY (area_id, release_id),
  FOREIGN KEY (area_id, candidate_id) REFERENCES candidate(area_id, candidate_id)
);
CREATE TABLE IF NOT EXISTS active_release (
  area_id TEXT PRIMARY KEY NOT NULL,
  release_id TEXT NOT NULL,
  FOREIGN KEY (area_id, release_id) REFERENCES knowledge_release(area_id, release_id)
);
CREATE TABLE IF NOT EXISTS audit_event (
  event_id TEXT PRIMARY KEY NOT NULL,
  area_id TEXT NOT NULL,
  action TEXT NOT NULL,
  actor TEXT NOT NULL,
  candidate_id TEXT,
  release_id TEXT,
  inventory_hash TEXT,
  detail TEXT,
  created_at TEXT NOT NULL
);
`;

function assertSafeDirectory(target, label) {
  if (typeof target !== 'string' || !path.isAbsolute(target) || target.includes('\0')) {
    fail(REASON_CODES.PATH_UNSAFE, `${label} must be an absolute path`);
  }
  let stat;
  try {
    stat = fs.lstatSync(target);
  } catch {
    fail(REASON_CODES.PATH_UNSAFE, `${label} is unavailable`);
  }
  if (stat.isSymbolicLink() || !stat.isDirectory()) {
    fail(REASON_CODES.PATH_UNSAFE, `${label} must be a real directory`);
  }
  return fs.realpathSync(target);
}

function configureAreas(input) {
  if (!Array.isArray(input) || input.length === 0) {
    fail(REASON_CODES.SCHEMA_INVALID, 'At least one knowledge area is required');
  }
  const areas = new Map();
  for (const area of input) {
    if (!area || typeof area.id !== 'string' || !AREA_ID.test(area.id) || areas.has(area.id)) {
      fail(REASON_CODES.SCHEMA_INVALID, 'Knowledge area ID is invalid or duplicated');
    }
    const groups = new Map();
    for (const action of ACTIONS) {
      const members = area.groups?.[action] ?? [];
      if (!Array.isArray(members) || !members.every(group => typeof group === 'string' && group)) {
        fail(REASON_CODES.SCHEMA_INVALID, 'Knowledge area groups must be an array of group IDs');
      }
      groups.set(action, new Set(members));
    }
    const trustedRoots = area.trustedRoots ?? [];
    if (!Array.isArray(trustedRoots)) {
      fail(REASON_CODES.SCHEMA_INVALID, 'Trusted source roots must be an array');
    }
    areas.set(area.id, {
      groups,
      trustedRoots: trustedRoots.map(root => {
        if (!root || typeof root.path !== 'string' || !path.isAbsolute(root.path)) {
          fail(REASON_CODES.PATH_UNSAFE, 'Trusted source roots must be absolute');
        }
        return { ...root };
      }),
      maxSourceUnits: area.maxSourceUnits,
    });
  }
  return areas;
}

function principalGroups(principal) {
  return (
    Array.isArray(principal?.groups) &&
    principal.groups.length > 0 &&
    principal.groups.every(group => typeof group === 'string' && group.length > 0)
  );
}

/**
 * One service instance per server or operator process. Principals are supplied by
 * the trusted host after authentication, never by a tool's input arguments.
 */
function openSharedKnowledge({
  root,
  areas: configuredAreas,
  readOnly = true,
  fourEyes = true,
} = {}) {
  if (typeof fourEyes !== 'boolean') {
    fail(REASON_CODES.SCHEMA_INVALID, 'fourEyes must be a boolean');
  }
  const resolvedRoot = (() => {
    if (typeof root !== 'string' || !path.isAbsolute(root) || root.includes('\0')) {
      fail(REASON_CODES.PATH_UNSAFE, 'Shared knowledge root must be absolute');
    }
    if (!readOnly) fs.mkdirSync(root, { recursive: true });
    return assertSafeDirectory(root, 'Shared knowledge root');
  })();
  const areas = configureAreas(configuredAreas);
  const db = openSqliteDatabase(path.join(resolvedRoot, 'shared-knowledge.sqlite'), {
    readOnly,
    // DELETE journal lets a read-only MCP process query a read-only volume.
    journalMode: 'DELETE',
  });
  try {
    if (!readOnly) db.exec(SCHEMA);
  } catch (err) {
    db.close();
    throw err;
  }

  function authorize(principal, areaId, action) {
    const area = areas.get(areaId);
    if (
      !area ||
      typeof principal?.subject !== 'string' ||
      !SUBJECT_ID.test(principal.subject) ||
      !principalGroups(principal) ||
      !principal.groups.some(group => area.groups.get(action).has(group)) ||
      (readOnly && action !== 'read')
    ) {
      fail(REASON_CODES.POLICY_DENIED, 'Knowledge area access denied');
    }
    return area;
  }

  function knowledgeRoot(areaId, candidateId) {
    if (typeof candidateId !== 'string' || !RECORD_ID.test(candidateId)) {
      fail(REASON_CODES.SNAPSHOT_NOT_FOUND, 'Knowledge candidate unavailable');
    }
    const directory = path.join(resolvedRoot, 'areas', areaId, candidateId);
    if (fs.existsSync(directory)) {
      const real = assertSafeDirectory(directory, 'Knowledge candidate directory');
      const expected = path.join(resolvedRoot, 'areas', areaId, candidateId);
      if (real !== expected) {
        fail(REASON_CODES.PATH_UNSAFE, 'Knowledge candidate directory escaped its area');
      }
    }
    return directory;
  }

  function active(areaId) {
    return db.get(
      `SELECT knowledge_release.*, candidate.snapshot_id, candidate.inventory_hash
       FROM active_release JOIN knowledge_release USING (area_id, release_id)
       JOIN candidate USING (area_id, candidate_id)
       WHERE area_id = @areaId`,
      { areaId }
    );
  }

  function candidate(areaId, candidateId) {
    if (typeof candidateId !== 'string' || !RECORD_ID.test(candidateId)) {
      fail(REASON_CODES.SNAPSHOT_NOT_FOUND, 'Knowledge candidate unavailable');
    }
    const row = db.get(
      'SELECT * FROM candidate WHERE area_id = @areaId AND candidate_id = @candidateId',
      { areaId, candidateId }
    );
    if (!row) fail(REASON_CODES.SNAPSHOT_NOT_FOUND, 'Knowledge candidate unavailable');
    return row;
  }

  function releaseInfo(row) {
    return (
      row && {
        releaseId: row.release_id,
        snapshotId: row.snapshot_id,
        sourceInventoryHash: row.inventory_hash,
        publishedAt: row.published_at,
      }
    );
  }

  function writeAudit({ areaId, action, actor, candidateId, releaseId, inventoryHash, detail }) {
    db.run(
      `INSERT INTO audit_event (
         event_id, area_id, action, actor, candidate_id, release_id, inventory_hash, detail, created_at
       ) VALUES (
         @eventId, @areaId, @action, @actor, @candidateId, @releaseId, @inventoryHash, @detail, @createdAt
       )`,
      {
        eventId: randomUUID(),
        areaId,
        action,
        actor,
        candidateId: candidateId ?? null,
        releaseId: releaseId ?? null,
        inventoryHash: inventoryHash ?? null,
        detail: detail ?? null,
        createdAt: new Date().toISOString(),
      }
    );
  }

  function validateCandidate(areaId, row) {
    const directory = knowledgeRoot(areaId, row.candidate_id);
    const store = openProjectKnowledgeStore({
      rootPath: directory,
      projectId: areaId,
      readOnly: true,
    });
    try {
      const snapshot = store.getCurrentSnapshot();
      if (
        snapshot.snapshotId !== row.snapshot_id ||
        snapshot.sourceInventoryHash !== row.inventory_hash
      ) {
        fail(
          REASON_CODES.MIXED_GENERATION,
          'Knowledge candidate no longer matches its recorded identity'
        );
      }
      const index = loadIndexFiles(resolveSnapshotIndexDir(directory, snapshot.snapshotId));
      if (
        index.manifest.projectId !== areaId ||
        index.manifest.snapshotId !== snapshot.snapshotId
      ) {
        fail(REASON_CODES.MIXED_GENERATION, 'Knowledge candidate index does not match');
      }
    } finally {
      store.close();
    }
  }

  function prepare(principal, { areaId } = {}) {
    const area = authorize(principal, areaId, 'prepare');
    if (area.trustedRoots.length === 0) {
      fail(REASON_CODES.UNTRUSTED_ROOT, 'No sources are configured for this knowledge area');
    }
    for (const trusted of area.trustedRoots) {
      assertSafeDirectory(trusted.path, 'Trusted source root');
    }
    const baseReleaseId = active(areaId)?.release_id ?? null;
    const candidateId = randomUUID();
    const directory = knowledgeRoot(areaId, candidateId);
    fs.mkdirSync(path.dirname(directory), { recursive: true });
    fs.mkdirSync(directory);
    const created = assertSafeDirectory(directory, 'Knowledge candidate directory');
    if (created !== path.join(resolvedRoot, 'areas', areaId, candidateId)) {
      fail(REASON_CODES.PATH_UNSAFE, 'Knowledge candidate directory escaped its area');
    }
    try {
      const engine = createSnapshotEngine({
        knowledgeRoot: directory,
        projectId: areaId,
        trustedRoots: area.trustedRoots,
      });
      let result;
      try {
        result = engine.fullRebuild({ maxSourceUnits: area.maxSourceUnits });
      } finally {
        engine.close();
      }
      const { snapshotId, sourceInventoryHash } = result.snapshot;
      validateCandidate(areaId, {
        candidate_id: candidateId,
        snapshot_id: snapshotId,
        inventory_hash: sourceInventoryHash,
      });
      const preparedAt = new Date().toISOString();
      db.begin();
      try {
        db.run(
          `INSERT INTO candidate (
             area_id, candidate_id, snapshot_id, inventory_hash, base_release_id, prepared_by, prepared_at
           ) VALUES (
             @areaId, @candidateId, @snapshotId, @sourceInventoryHash, @baseReleaseId, @subject, @preparedAt
           )`,
          {
            areaId,
            candidateId,
            snapshotId,
            sourceInventoryHash,
            baseReleaseId,
            subject: principal.subject,
            preparedAt,
          }
        );
        writeAudit({
          areaId,
          action: 'prepare',
          actor: principal.subject,
          candidateId,
          inventoryHash: sourceInventoryHash,
          detail: baseReleaseId,
        });
        db.commit();
      } catch (err) {
        db.rollback();
        throw err;
      }
      return {
        candidateId,
        snapshotId,
        sourceInventoryHash,
        baseReleaseId,
        counts: result.counts,
      };
    } catch (err) {
      if (fs.existsSync(directory)) {
        const resolved = fs.realpathSync(directory);
        if (resolved === path.join(resolvedRoot, 'areas', areaId, candidateId)) {
          fs.rmSync(resolved, { recursive: true, force: true });
        }
      }
      throw err;
    }
  }

  function listSourceUnits(areaId, row) {
    const store = openProjectKnowledgeStore({
      rootPath: knowledgeRoot(areaId, row.candidate_id),
      projectId: areaId,
      readOnly: true,
    });
    try {
      return store.listSourceUnits(areaId, row.snapshot_id);
    } finally {
      store.close();
    }
  }

  function review(principal, { areaId, candidateId } = {}) {
    authorize(principal, areaId, 'publish');
    const row = candidate(areaId, candidateId);
    validateCandidate(areaId, row);
    const currentReleaseId = active(areaId)?.release_id ?? null;
    if (row.base_release_id !== currentReleaseId) {
      fail(
        REASON_CODES.CURRENT_POINTER_MISMATCH,
        'The active release changed; prepare a new candidate'
      );
    }
    const base =
      row.base_release_id &&
      db.get(
        `SELECT candidate.* FROM knowledge_release JOIN candidate USING (area_id, candidate_id)
       WHERE area_id = @areaId AND release_id = @releaseId`,
        { areaId, releaseId: row.base_release_id }
      );
    const diff = planInventoryDiff(
      base ? listSourceUnits(areaId, base) : [],
      listSourceUnits(areaId, row)
    );
    const entry = unit => ({ rootId: unit.trustedRootId, relativePath: unit.relativePath });
    const reviewedAt = new Date().toISOString();
    const result = {
      candidateId,
      snapshotId: row.snapshot_id,
      sourceInventoryHash: row.inventory_hash,
      baseReleaseId: row.base_release_id,
      currentReleaseId,
      reviewedBy: principal.subject,
      reviewedAt,
      counts: diff.counts,
      added: diff.added.slice(0, 100).map(entry),
      changed: diff.changed.slice(0, 100).map(change => entry(change.next)),
      removed: diff.deleted.slice(0, 100).map(entry),
    };

    // Record a review only after its complete inventory diff is available.
    db.begin();
    try {
      // Reject a concurrent publish or restore that occurred while computing the diff.
      if ((active(areaId)?.release_id ?? null) !== currentReleaseId) {
        fail(
          REASON_CODES.CURRENT_POINTER_MISMATCH,
          'The active release changed; prepare a new candidate'
        );
      }
      db.run(
        `UPDATE candidate
         SET reviewed_by = @subject, reviewed_at = @reviewedAt, review_inventory_hash = @inventoryHash
         WHERE area_id = @areaId AND candidate_id = @candidateId`,
        {
          areaId,
          candidateId,
          subject: principal.subject,
          reviewedAt,
          inventoryHash: row.inventory_hash,
        }
      );
      writeAudit({
        areaId,
        action: 'review',
        actor: principal.subject,
        candidateId,
        inventoryHash: row.inventory_hash,
        detail: currentReleaseId,
      });
      db.commit();
    } catch (err) {
      db.rollback();
      throw err;
    }
    return result;
  }

  function publish(
    principal,
    { areaId, candidateId, expectedReleaseId, sourceInventoryHash } = {}
  ) {
    authorize(principal, areaId, 'publish');
    return changeRelease(
      areaId,
      principal.subject,
      expectedReleaseId,
      previousReleaseId => {
        const row = candidate(areaId, candidateId);
        if (row.base_release_id !== previousReleaseId) {
          fail(
            REASON_CODES.CURRENT_POINTER_MISMATCH,
            'The active release changed; prepare a new candidate'
          );
        }
        if (
          typeof sourceInventoryHash !== 'string' ||
          !HASH.test(sourceInventoryHash) ||
          sourceInventoryHash !== row.inventory_hash
        ) {
          fail(
            REASON_CODES.PUBLISH_INCOMPLETE,
            'The approved source inventory does not match the candidate'
          );
        }
        if (
          !row.reviewed_by ||
          !row.reviewed_at ||
          row.review_inventory_hash !== row.inventory_hash
        ) {
          fail(
            REASON_CODES.PUBLISH_INCOMPLETE,
            'The candidate must be reviewed before publication'
          );
        }
        if (fourEyes && row.prepared_by === principal.subject) {
          fail(
            REASON_CODES.POLICY_DENIED,
            'Preparation and publication require different identities'
          );
        }
        return row;
      },
      'publish'
    );
  }

  function restore(principal, { areaId, releaseId, expectedReleaseId } = {}) {
    authorize(principal, areaId, 'publish');
    return changeRelease(
      areaId,
      principal.subject,
      expectedReleaseId,
      previousReleaseId => {
        if (
          typeof releaseId !== 'string' ||
          !RECORD_ID.test(releaseId) ||
          releaseId === previousReleaseId
        ) {
          fail(REASON_CODES.SNAPSHOT_NOT_FOUND, 'Previous knowledge release unavailable');
        }
        const row = db.get(
          `SELECT candidate.*, release_id AS restored_from_release_id
         FROM knowledge_release JOIN candidate USING (area_id, candidate_id)
         WHERE area_id = @areaId AND release_id = @releaseId`,
          { areaId, releaseId }
        );
        if (!row) fail(REASON_CODES.SNAPSHOT_NOT_FOUND, 'Previous knowledge release unavailable');
        return row;
      },
      'restore'
    );
  }

  function changeRelease(areaId, subject, expectedReleaseId, selectCandidate, action) {
    db.begin();
    try {
      const previousReleaseId = active(areaId)?.release_id ?? null;
      if (expectedReleaseId !== previousReleaseId) {
        fail(
          REASON_CODES.CURRENT_POINTER_MISMATCH,
          'The active release changed; review the current release'
        );
      }
      const row = selectCandidate(previousReleaseId);
      validateCandidate(areaId, row);
      const releaseId = randomUUID();
      const publishedAt = new Date().toISOString();
      db.run(
        `INSERT INTO knowledge_release (
           area_id, release_id, candidate_id, previous_release_id, restored_from_release_id, published_by, published_at
         ) VALUES (@areaId, @releaseId, @candidateId, @previousReleaseId, @restoredFromReleaseId, @subject, @publishedAt)`,
        {
          areaId,
          releaseId,
          candidateId: row.candidate_id,
          previousReleaseId,
          restoredFromReleaseId: row.restored_from_release_id ?? null,
          subject,
          publishedAt,
        }
      );
      db.run(
        `INSERT INTO active_release (area_id, release_id) VALUES (@areaId, @releaseId)
         ON CONFLICT(area_id) DO UPDATE SET release_id = excluded.release_id`,
        { areaId, releaseId }
      );
      writeAudit({
        areaId,
        action,
        actor: subject,
        candidateId: row.candidate_id,
        releaseId,
        inventoryHash: row.inventory_hash,
        detail: row.restored_from_release_id ?? previousReleaseId,
      });
      db.commit();
      return {
        releaseId,
        snapshotId: row.snapshot_id,
        sourceInventoryHash: row.inventory_hash,
        publishedAt,
      };
    } catch (err) {
      db.rollback();
      throw err;
    }
  }

  function status(principal, { areaId } = {}) {
    authorize(principal, areaId, 'read');
    return releaseInfo(active(areaId));
  }

  function query(principal, { areaId, query: text, limit = 20 } = {}) {
    authorize(principal, areaId, 'read');
    if (
      typeof text !== 'string' ||
      !text.trim() ||
      text.length > 1000 ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 50
    ) {
      fail(
        REASON_CODES.SCHEMA_INVALID,
        'A query up to 1000 characters and a limit from 1 to 50 are required'
      );
    }
    const row = active(areaId);
    if (!row) fail(REASON_CODES.SNAPSHOT_NOT_CURRENT, 'No knowledge release is active');
    const retriever = createProjectRetriever({
      knowledgeRoot: knowledgeRoot(areaId, row.candidate_id),
      projectId: areaId,
    });
    try {
      const result = retriever.retrieve({ query: text, limit, snapshotId: row.snapshot_id });
      return {
        ...releaseInfo(row),
        totalMatched: result.totalMatched,
        omitted: result.omitted,
        hits: result.hits.map(({ docId, kind, title, score }) => ({ docId, kind, title, score })),
      };
    } finally {
      retriever.close();
    }
  }

  function history(principal, { areaId } = {}) {
    authorize(principal, areaId, 'publish');
    return db.all(
      `SELECT release_id AS releaseId, candidate_id AS candidateId, previous_release_id AS previousReleaseId,
              restored_from_release_id AS restoredFromReleaseId,
              published_by AS publishedBy, published_at AS publishedAt
       FROM knowledge_release WHERE area_id = @areaId ORDER BY rowid DESC LIMIT 100`,
      { areaId }
    );
  }

  function audit(principal, { areaId } = {}) {
    authorize(principal, areaId, 'publish');
    return db.all(
      `SELECT event_id AS eventId, action, actor, candidate_id AS candidateId,
              release_id AS releaseId, inventory_hash AS sourceInventoryHash,
              detail, created_at AS createdAt
       FROM audit_event WHERE area_id = @areaId ORDER BY created_at DESC, rowid DESC LIMIT 200`,
      { areaId }
    );
  }

  return {
    prepare,
    review,
    publish,
    restore,
    status,
    query,
    history,
    audit,
    close: db.close,
  };
}

module.exports = { openSharedKnowledge };
