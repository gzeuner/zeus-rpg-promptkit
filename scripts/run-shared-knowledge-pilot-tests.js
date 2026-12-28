#!/usr/bin/env node
'use strict';

const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { probeNodeSqlite } = require('../src/projectIntelligence/store/sqliteDriver');

const ROOT = path.resolve(__dirname, '..');
const FILES = [
  'tests/mcp-shared-knowledge-http.test.js',
  'tests/project-intelligence-shared-knowledge.test.js',
  'tests/shared-knowledge-pilot.test.js',
  'tests/shared-knowledge-security.test.js',
];

const probe = probeNodeSqlite();
if (!probe.available) {
  console.error(
    `Shared knowledge pilot tests require node:sqlite DatabaseSync. ${probe.reason || ''}`.trim()
  );
  process.exit(1);
}

const result = spawnSync(process.execPath, ['--test', ...FILES], {
  cwd: ROOT,
  env: { ...process.env, ZEUS_SHARED_KNOWLEDGE_REQUIRED: '1' },
  stdio: 'inherit',
});
process.exit(result.status === null ? 1 : result.status);
