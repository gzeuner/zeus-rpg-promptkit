'use strict';

const { version } = require('../../package.json');

const PROTOCOL_VERSION = '2025-11-25';
const FALLBACK_PROTOCOL_VERSION = '2025-03-26';
const PROTOCOL_VERSIONS = new Set([PROTOCOL_VERSION, FALLBACK_PROTOCOL_VERSION]);
const AREA_ID = /^[a-z][a-z0-9-]{0,62}$/;
const QUERY_TOOL = 'zeus.shared-knowledge.query';
const STATUS_TOOL = 'zeus.shared-knowledge.status';
const AREA_PROPERTY = { type: 'string', pattern: AREA_ID.source };
const TOOLS = [
  {
    name: QUERY_TOOL,
    description: 'Search the published knowledge for an authorized area.',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        areaId: AREA_PROPERTY,
        query: { type: 'string', minLength: 1, maxLength: 1000 },
        limit: { type: 'integer', minimum: 1, maximum: 50 },
      },
      required: ['areaId', 'query'],
    },
  },
  {
    name: STATUS_TOOL,
    description: 'Read the published version for an authorized area.',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: { areaId: AREA_PROPERTY },
      required: ['areaId'],
    },
  },
];

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseOrigin(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new TypeError('allowedOrigins must contain HTTP origins');
  }
  if (!['http:', 'https:'].includes(url.protocol) || value !== url.origin) {
    throw new TypeError('allowedOrigins must contain exact HTTP origins');
  }
  return url.origin;
}

function bearerChallenge(resourceMetadataUrl) {
  if (resourceMetadataUrl === undefined) return 'Bearer';
  let url;
  try {
    url = new URL(resourceMetadataUrl);
  } catch {
    throw new TypeError('resourceMetadataUrl must be an HTTPS URL');
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.hash ||
    /["\\]/.test(url.href)
  ) {
    throw new TypeError('resourceMetadataUrl must be an HTTPS protected resource metadata URL');
  }
  return `Bearer resource_metadata="${url.href}"`;
}

function normalizePrincipal(value) {
  if (
    !isRecord(value) ||
    typeof value.subject !== 'string' ||
    !value.subject.trim() ||
    !Array.isArray(value.groups) ||
    value.groups.length === 0 ||
    !value.groups.every(group => typeof group === 'string' && group.trim())
  ) {
    return null;
  }
  return Object.freeze({ subject: value.subject, groups: Object.freeze([...value.groups]) });
}

function acceptsMediaType(accept, expected) {
  return (
    typeof accept === 'string' &&
    accept.split(',').some(entry => {
      const [type, ...parameters] = entry.split(';').map(part => part.trim().toLowerCase());
      const quality = parameters.find(part => /^q\s*=/.test(part));
      if (quality) {
        const weight = quality.split('=')[1].trim();
        if (!/^(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/.test(weight) || Number(weight) === 0) {
          return false;
        }
      }
      return type === expected;
    })
  );
}

function reply(res, status, payload, headers = {}) {
  if (res.destroyed || res.writableEnded) return;
  res.writeHead(status, {
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }),
    ...headers,
  });
  res.end(payload);
}

function rejectRequest(req, res, status, headers = {}) {
  // Close on an unread request body so a rejected upload cannot hold this connection.
  reply(res, status, undefined, { Connection: 'close', ...headers });
  req.resume();
}

function rpcError(code, message, id) {
  return JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } });
}

function rpcResult(id, result) {
  return JSON.stringify({ jsonrpc: '2.0', id, result });
}

function toolError(id) {
  return rpcResult(id, {
    isError: true,
    content: [{ type: 'text', text: 'Knowledge request unavailable.' }],
  });
}

async function readJsonBody(req, maxRequestBytes) {
  if (Number(req.headers['content-length']) > maxRequestBytes) return { tooLarge: true };
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    bytes += data.length;
    if (bytes > maxRequestBytes) return { tooLarge: true };
    chunks.push(data);
  }
  try {
    const decoder = new TextDecoder('utf-8', { fatal: true });
    return { message: JSON.parse(decoder.decode(Buffer.concat(chunks, bytes))) };
  } catch {
    return { invalidJson: true };
  }
}

function validMessage(message) {
  return (
    isRecord(message) &&
    message.jsonrpc === '2.0' &&
    typeof message.method === 'string' &&
    Boolean(message.method) &&
    (message.params === undefined || isRecord(message.params)) &&
    (message.id === undefined || typeof message.id === 'string' || Number.isFinite(message.id)) &&
    !Object.hasOwn(message, 'result') &&
    !Object.hasOwn(message, 'error')
  );
}

function validToolArgs(name, args) {
  if (!isRecord(args) || typeof args.areaId !== 'string' || !AREA_ID.test(args.areaId))
    return false;
  if (name === STATUS_TOOL) return Object.keys(args).every(key => key === 'areaId');
  return (
    Object.keys(args).every(key => ['areaId', 'query', 'limit'].includes(key)) &&
    typeof args.query === 'string' &&
    Boolean(args.query.trim()) &&
    args.query.length <= 1000 &&
    (args.limit === undefined ||
      (Number.isInteger(args.limit) && args.limit >= 1 && args.limit <= 50))
  );
}

async function callTool({ service, principal, id, params, protocolVersion, maxResponseBytes }) {
  const { name, arguments: args } = params;
  if (name !== QUERY_TOOL && name !== STATUS_TOOL) return rpcError(-32602, 'Unknown tool', id);
  if (!validToolArgs(name, args)) return rpcError(-32602, 'Invalid tool arguments', id);
  try {
    const { areaId, query, limit } = args;
    const payload =
      name === QUERY_TOOL
        ? await service.query(principal, { areaId, query, limit })
        : ((await service.status(principal, { areaId })) ?? { release: null });
    if (!isRecord(payload) || payload.ok === false) return toolError(id);
    const result = rpcResult(id, {
      content: [{ type: 'text', text: JSON.stringify(payload) }],
      ...(protocolVersion === PROTOCOL_VERSION ? { structuredContent: payload } : {}),
    });
    return Buffer.byteLength(result, 'utf8') <= maxResponseBytes ? result : toolError(id);
  } catch {
    return toolError(id);
  }
}

/**
 * Mount this handler on a single MCP route. The host owns transport timeouts,
 * TLS, OAuth discovery and authentication. authenticate(req) returns a verified
 * principal {subject, groups}, or null to refuse access.
 */
function createSharedKnowledgeHttpHandler({
  service,
  authenticate,
  allowedOrigins = [],
  resourceMetadataUrl,
  maxRequestBytes = 32 * 1024,
  maxResponseBytes = 1024 * 1024,
} = {}) {
  if (typeof authenticate !== 'function') throw new TypeError('authenticate is required');
  if (typeof service?.query !== 'function' || typeof service?.status !== 'function') {
    throw new TypeError('service must expose query and status');
  }
  if (!Array.isArray(allowedOrigins)) throw new TypeError('allowedOrigins must be an array');
  if (
    !Number.isSafeInteger(maxRequestBytes) ||
    maxRequestBytes < 1 ||
    !Number.isSafeInteger(maxResponseBytes) ||
    maxResponseBytes < 1
  ) {
    throw new TypeError('Response and request byte limits must be positive safe integers');
  }
  const origins = new Set(allowedOrigins.map(parseOrigin));
  const challenge = bearerChallenge(resourceMetadataUrl);

  return async function handleSharedKnowledgeHttp(req, res) {
    const { origin, accept } = req.headers;
    if (origin !== undefined && !origins.has(origin)) return rejectRequest(req, res, 403);
    if (req.method !== 'POST') return rejectRequest(req, res, 405, { Allow: 'POST' });

    let principal;
    try {
      principal = normalizePrincipal(await authenticate(req));
    } catch {
      principal = null;
    }
    if (!principal) return rejectRequest(req, res, 401, { 'WWW-Authenticate': challenge });

    const protocolVersion = req.headers['mcp-protocol-version'] ?? FALLBACK_PROTOCOL_VERSION;
    if (!PROTOCOL_VERSIONS.has(protocolVersion)) return rejectRequest(req, res, 400);
    if (
      !acceptsMediaType(accept, 'application/json') ||
      !acceptsMediaType(accept, 'text/event-stream')
    ) {
      return rejectRequest(req, res, 406);
    }
    const contentType = req.headers['content-type']?.split(';')[0].trim().toLowerCase();
    const encoding = req.headers['content-encoding'] ?? 'identity';
    if (contentType !== 'application/json' || encoding !== 'identity') {
      return rejectRequest(req, res, 415);
    }

    let body;
    try {
      body = await readJsonBody(req, maxRequestBytes);
    } catch {
      return rejectRequest(req, res, 400);
    }
    if (body.tooLarge) return rejectRequest(req, res, 413);
    if (body.invalidJson) return reply(res, 400, rpcError(-32700, 'Parse error'));
    const message = body.message;
    if (!validMessage(message)) return reply(res, 400, rpcError(-32600, 'Invalid Request'));

    const { method, id, params = {} } = message;
    if (id === undefined) {
      return reply(res, method.startsWith('notifications/') ? 202 : 400);
    }
    if (method === 'initialize') {
      if (
        typeof params.protocolVersion !== 'string' ||
        !params.protocolVersion ||
        !isRecord(params.capabilities) ||
        typeof params.clientInfo?.name !== 'string' ||
        typeof params.clientInfo?.version !== 'string'
      ) {
        return reply(res, 200, rpcError(-32602, 'Invalid initialization parameters', id));
      }
      const negotiated = PROTOCOL_VERSIONS.has(params.protocolVersion)
        ? params.protocolVersion
        : PROTOCOL_VERSION;
      return reply(
        res,
        200,
        rpcResult(id, {
          protocolVersion: negotiated,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'zeus-shared-knowledge', version },
        })
      );
    }
    if (method === 'ping') return reply(res, 200, rpcResult(id, {}));
    if (method === 'tools/list') return reply(res, 200, rpcResult(id, { tools: TOOLS }));
    if (method === 'tools/call') {
      const response = await callTool({
        service,
        principal,
        id,
        params,
        protocolVersion,
        maxResponseBytes,
      });
      return reply(res, 200, response);
    }
    return reply(res, 200, rpcError(-32601, 'Method not found', id));
  };
}

module.exports = { createSharedKnowledgeHttpHandler };
