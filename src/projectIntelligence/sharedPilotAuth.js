'use strict';

const SUBJECT_ID = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/;
const MAX_REPLY_BYTES = 64 * 1024;

function httpsUrl(value, field) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new TypeError(`${field} must be an HTTPS URL`);
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.hash) {
    throw new TypeError(`${field} must be an HTTPS URL without credentials or a fragment`);
  }
  return url;
}

function formComponent(value) {
  return new URLSearchParams({ v: value }).toString().slice(2);
}

async function readClaims(response) {
  if (!response.ok || response.body === null) {
    await response.body?.cancel();
    return null;
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of response.body) {
    total += chunk.byteLength;
    if (total > MAX_REPLY_BYTES) return null;
    chunks.push(chunk);
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, total)));
}

function createPilotAuthenticator(
  { issuer, introspectionEndpoint, resource, clientId, requiredScope },
  { clientSecret, fetchImpl = globalThis.fetch } = {}
) {
  httpsUrl(issuer, 'Issuer');
  const endpoint = httpsUrl(introspectionEndpoint, 'Introspection endpoint');
  httpsUrl(resource, 'Resource');
  if (
    typeof clientId !== 'string' ||
    !clientId.trim() ||
    typeof clientSecret !== 'string' ||
    !clientSecret.trim() ||
    typeof requiredScope !== 'string' ||
    !/^[\w.:-]+$/.test(requiredScope)
  ) {
    throw new TypeError('An introspection client ID, secret and required scope are required');
  }
  const credentials = Buffer.from(
    `${formComponent(clientId)}:${formComponent(clientSecret)}`
  ).toString('base64');

  return async function authenticate(req) {
    const header = req.headers.authorization;
    if (typeof header !== 'string' || header.length > 4096) return null;
    const token = /^Bearer ([A-Za-z0-9._~+/-]+=*)$/i.exec(header)?.[1];
    if (!token) return null;
    try {
      const response = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          authorization: `Basic ${credentials}`,
          accept: 'application/json',
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ token, token_type_hint: 'access_token' }),
        redirect: 'error',
        signal: AbortSignal.timeout(3000),
      });
      const claims = await readClaims(response);
      const now = Math.floor(Date.now() / 1000);
      const audiences = Array.isArray(claims?.aud) ? claims.aud : [claims?.aud];
      if (
        claims?.active !== true ||
        claims.iss !== issuer ||
        !audiences.includes(resource) ||
        !Number.isSafeInteger(claims.exp) ||
        claims.exp <= now ||
        (claims.nbf !== undefined && (!Number.isSafeInteger(claims.nbf) || claims.nbf > now)) ||
        (claims.token_type !== undefined &&
          (typeof claims.token_type !== 'string' ||
            claims.token_type.toLowerCase() !== 'bearer')) ||
        typeof claims.scope !== 'string' ||
        !claims.scope.split(' ').includes(requiredScope) ||
        typeof claims.sub !== 'string' ||
        !SUBJECT_ID.test(claims.sub) ||
        !Array.isArray(claims.groups) ||
        claims.groups.length === 0 ||
        claims.groups.length > 256 ||
        !claims.groups.every(
          group => typeof group === 'string' && group.length > 0 && group.length <= 256
        )
      ) {
        return null;
      }
      return { subject: claims.sub, groups: claims.groups };
    } catch {
      return null;
    }
  };
}

module.exports = { createPilotAuthenticator, httpsUrl };
