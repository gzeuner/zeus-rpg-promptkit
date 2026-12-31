'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const compose = fs.readFileSync(path.join(ROOT, 'compose.shared-knowledge.yml'), 'utf8');
const dockerfile = fs.readFileSync(path.join(ROOT, 'Dockerfile'), 'utf8');
const example = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'config/shared-knowledge-pilot.example.json'), 'utf8')
);
const workflow = fs.readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8');

test('shared knowledge Compose keeps separate listeners, secrets, and loopback publication', () => {
  assert.match(compose, /shared-admin:/);
  assert.match(compose, /shared-mcp:/);
  assert.match(compose, /127\.0\.0\.1:4791:4791/);
  assert.match(compose, /127\.0\.0\.1:4790:4790/);
  assert.match(compose, /shared-knowledge:\/data\/shared-knowledge:ro/);
  assert.match(compose, /ZEUS_SHARED_KNOWLEDGE_PILOT: enabled/);
  assert.match(compose, /read_only: true/);
  assert.match(compose, /no-new-privileges:true/);
  assert.match(compose, /cap_drop: \[ALL\]/);
  assert.match(compose, /shared-admin-introspection:/);
  assert.match(compose, /shared-mcp-introspection:/);
  assert.doesNotMatch(compose, /0\.0\.0\.0:4790:4790|0\.0\.0\.0:4791:4791|privileged:\s*true/);
  assert.match(compose, /ZEUS_PILOT_SECRET_FILE: \/run\/secrets\/introspection-client/);
  assert.doesNotMatch(compose, /(password|token|clientSecret)\s*[:=]\s*['"]?[A-Za-z0-9]/i);
  assert.doesNotMatch(compose, /synthetic-(admin|mcp)-secret/);
  assert.match(dockerfile, /\/data\/shared-knowledge/);
  assert.equal(example.fourEyes, true);
  assert.notEqual(example.mcp.clientId, example.admin.clientId);
});

test('pilot CI job requires SQLite tests and Compose health checks', () => {
  const section = workflow.slice(workflow.indexOf('shared-knowledge-pilot:'));
  assert.match(section, /name: Shared Knowledge Pilot/);
  assert.match(section, /node-version: 22/);
  assert.match(section, /npm run test:shared-knowledge-pilot/);
  assert.match(section, /docker compose -f compose.shared-knowledge.yml config --quiet/);
  assert.match(section, /chmod 644 "\$work\/admin.secret" "\$work\/mcp.secret"/);
  assert.match(section, /127\.0\.0\.1:4790\/healthz/);
  assert.match(section, /127\.0\.0\.1:4791\/healthz/);
  assert.match(section, /logs --no-color/);
  assert.doesNotMatch(section, /continue-on-error|\|\|\s*true/);
  assert.doesNotMatch(section, /chmod 600/);
});
