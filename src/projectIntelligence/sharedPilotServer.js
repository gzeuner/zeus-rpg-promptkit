'use strict';

const http = require('node:http');
const { openSharedKnowledge } = require('./sharedKnowledge');
const { REASON_CODES } = require('./store/errors');
const { createSharedKnowledgeHttpHandler } = require('../mcp/sharedKnowledgeHttp');
const { createPilotAuthenticator, httpsUrl } = require('./sharedPilotAuth');

const MAX_ADMIN_BYTES = 16 * 1024;
const AREA_ID = /^[a-z][a-z0-9-]{0,62}$/;
const RECORD_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const HASH = /^[a-f0-9]{64}$/;
const areaParam = value => typeof value === 'string' && AREA_ID.test(value);
const recordParam = value => typeof value === 'string' && RECORD_ID.test(value);
const releaseParam = value => value === null || recordParam(value);
const hashParam = value => typeof value === 'string' && HASH.test(value);

const ADMIN_ACTIONS = new Map([
  ['prepare', { areaId: areaParam }],
  ['review', { areaId: areaParam, candidateId: recordParam }],
  [
    'publish',
    {
      areaId: areaParam,
      candidateId: recordParam,
      expectedReleaseId: releaseParam,
      sourceInventoryHash: hashParam,
    },
  ],
  ['restore', { areaId: areaParam, releaseId: recordParam, expectedReleaseId: releaseParam }],
  ['history', { areaId: areaParam }],
  ['audit', { areaId: areaParam }],
]);

const ADMIN_ERRORS = new Map([
  [REASON_CODES.POLICY_DENIED, [403, 'Operation refused']],
  [REASON_CODES.SNAPSHOT_NOT_FOUND, [404, 'Requested record unavailable']],
  [REASON_CODES.CURRENT_POINTER_MISMATCH, [409, 'Active release changed']],
  [REASON_CODES.INDEX_CORRUPT, [409, 'Candidate validation failed']],
  [REASON_CODES.INDEX_UNAVAILABLE, [409, 'Candidate validation failed']],
  [REASON_CODES.MIXED_GENERATION, [409, 'Candidate validation failed']],
  [REASON_CODES.PUBLISH_INCOMPLETE, [409, 'Candidate validation failed']],
  [REASON_CODES.SCHEMA_INVALID, [400, 'Invalid operation input']],
]);

function reply(res, status, body, headers = {}) {
  if (res.destroyed || res.writableEnded) return;
  res.writeHead(status, {
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    ...headers,
  });
  res.end(body === undefined ? undefined : JSON.stringify(body));
}

function reject(req, res, status, error, headers = {}) {
  reply(res, status, { error }, { connection: 'close', ...headers });
  req.resume();
}

async function readAdminBody(req) {
  if (Number(req.headers['content-length']) > MAX_ADMIN_BYTES) return { tooLarge: true };
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > MAX_ADMIN_BYTES) return { tooLarge: true };
    chunks.push(chunk);
  }
  const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, bytes));
  return { params: JSON.parse(text) };
}

function validParams(params, schema) {
  return (
    params &&
    typeof params === 'object' &&
    !Array.isArray(params) &&
    Object.keys(params).length === Object.keys(schema).length &&
    Object.entries(schema).every(([key, check]) => Object.hasOwn(params, key) && check(params[key]))
  );
}

function createAdminHandler({ service, authenticate, allowedOrigins, challenge }) {
  const origins = new Set(allowedOrigins);
  return async function handleAdmin(req, res) {
    if (req.headers.origin !== undefined && !origins.has(req.headers.origin)) {
      return reject(req, res, 403, 'Operation refused');
    }
    const operation = req.url.slice('/admin/'.length);
    const schema = ADMIN_ACTIONS.get(operation);
    if (!schema) return reject(req, res, 404, 'Route unavailable');
    if (req.method !== 'POST')
      return reject(req, res, 405, 'Method unavailable', { allow: 'POST' });
    const principal = await authenticate(req);
    if (!principal)
      return reject(req, res, 401, 'Authentication required', { 'www-authenticate': challenge });
    const contentType = req.headers['content-type']?.split(';')[0].trim().toLowerCase();
    if (
      contentType !== 'application/json' ||
      (req.headers['content-encoding'] ?? 'identity') !== 'identity'
    ) {
      return reject(req, res, 415, 'JSON content required');
    }
    let body;
    try {
      body = await readAdminBody(req);
    } catch {
      return reject(req, res, 400, 'Invalid JSON body');
    }
    if (body.tooLarge) return reject(req, res, 413, 'Request body too large');
    if (!validParams(body.params, schema)) return reject(req, res, 400, 'Invalid operation input');
    try {
      return reply(res, 200, { result: service[operation](principal, body.params) });
    } catch (err) {
      const [status, error] = ADMIN_ERRORS.get(err?.reasonCode) ?? [503, 'Operation unavailable'];
      return reply(res, status, { error });
    }
  };
}

function normalizeOrigins(origins = []) {
  if (
    !Array.isArray(origins) ||
    !origins.every(origin => {
      try {
        const url = httpsUrl(origin, 'Origin');
        return origin === url.origin;
      } catch {
        return false;
      }
    })
  )
    throw new TypeError('Allowed origins must be exact HTTPS origins');
  return origins;
}

function createSharedPilotServer({ mode, config, root, clientSecret, fetchImpl } = {}) {
  if (mode !== 'mcp' && mode !== 'admin') throw new TypeError('Pilot mode must be mcp or admin');
  const mcp = mode === 'mcp';
  const route = mcp ? '/mcp' : '/admin';
  const source = config?.[mode];
  const resource = httpsUrl(source?.resource, 'Resource');
  if (resource.pathname !== route || resource.search) {
    throw new TypeError(`Resource URL must end in ${route} without a query string`);
  }
  const metadataPath = `/.well-known/oauth-protected-resource${route}`;
  const resourceMetadataUrl = new URL(metadataPath, resource).href;
  const authSettings = {
    ...source,
    issuer: config.issuer,
    introspectionEndpoint: config.introspectionEndpoint,
  };
  const authenticate = createPilotAuthenticator(authSettings, { clientSecret, fetchImpl });
  const allowedOrigins = normalizeOrigins(source.allowedOrigins);
  const service = openSharedKnowledge({
    root,
    areas: config.areas,
    readOnly: mcp,
    fourEyes: config.fourEyes !== false,
  });
  const challenge = `Bearer resource_metadata="${resourceMetadataUrl}"`;
  const handler = mcp
    ? createSharedKnowledgeHttpHandler({
        service,
        authenticate,
        resourceMetadataUrl,
        allowedOrigins,
      })
    : createAdminHandler({ service, authenticate, allowedOrigins, challenge });

  const server = http.createServer(
    { requestTimeout: 15_000, headersTimeout: 10_000 },
    (req, res) => {
      if (req.url === '/healthz' && req.method === 'GET')
        return reply(res, 200, { status: 'ready' });
      if (req.url === metadataPath && req.method === 'GET') {
        return reply(res, 200, {
          resource: source.resource,
          authorization_servers: [config.issuer],
          scopes_supported: [source.requiredScope],
          bearer_methods_supported: ['header'],
        });
      }
      if (mcp ? req.url === route : req.url.startsWith('/admin/')) {
        return handler(req, res).catch(() => reject(req, res, 503, 'Operation unavailable'));
      }
      return reject(req, res, 404, 'Route unavailable');
    }
  );
  server.once('close', service.close);
  server.once('error', () => {
    if (!server.listening) service.close();
  });
  return server;
}

module.exports = { createSharedPilotServer };
