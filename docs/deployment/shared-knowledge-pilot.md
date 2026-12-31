# Run a shared knowledge pilot

The [shared knowledge service](shared-knowledge.md) has two Docker entry points.
The MCP listener serves search and status on port 4790. The operator listener
prepares, reviews, publishes and restores releases on port 4791. The listeners
share a SQLite registry and snapshot volume. Only the operator listener mounts
the source directories and can write to the snapshot volume.

Pilot mode is off unless `ZEUS_SHARED_KNOWLEDGE_PILOT=enabled`. The process
binds to loopback by default. Compose may bind `0.0.0.0` inside the container
only because host publishing stays on `127.0.0.1`.

## Runtime

- Community package engines remain Node.js `>=20.19.0`.
- The pilot requires Node.js with unflagged `node:sqlite`. This integration
  proved Node.js 22.13.0 and 22.18.0. Node.js 20.20.2 does not provide
  `node:sqlite`.
- The reference image stays `node:22.18.0-bookworm-slim`.
- Windows Node 22 CI runs the same pilot SQLite suite. Docker Compose is
  validated on the Linux pilot job.

## Configure identity and inputs

1. Copy [the example configuration](../../config/shared-knowledge-pilot.example.json)
   to an operator-managed location. Configure the HTTPS issuer, its
   [OAuth token introspection endpoint](https://www.rfc-editor.org/rfc/rfc7662),
   and separate introspection clients. Configure the fully qualified public
   resource URLs ending in `/mcp` and `/admin`.
2. Set the token audience to the exact resource URL and issue the scopes
   configured under `mcp.requiredScope` and `admin.requiredScope`. The
   introspection response must supply `active`, `iss`, `aud`, `exp`, `scope`,
   an opaque `sub`, and a non-empty verified `groups` array. `nbf` is honored
   when present. Use each area's groups to grant reading, preparation, and
   publication independently. Keep `fourEyes` enabled so preparation and
   publication use different identities.
3. Give each area a directory of approved sources under the configured host
   source directory. Use an isolated copy with a fixed revision for each
   import.
4. Put the configuration and the two introspection secrets outside the build
   context or under the ignored `.local/` directory. The container runs as uid
   `1000`. Compose mounts those files with host ownership, so they must be
   readable by uid `1000`. A mode `600` file owned by a different host user is
   not readable inside the container.

| Variable                  | Local file or directory                             |
| ------------------------- | --------------------------------------------------- |
| `ZEUS_PILOT_CONFIG`       | Operator-managed JSON configuration                 |
| `ZEUS_PILOT_SOURCES`      | Directory with the approved input trees             |
| `ZEUS_PILOT_MCP_SECRET`   | Introspection secret file for the MCP resource      |
| `ZEUS_PILOT_ADMIN_SECRET` | Introspection secret file for the operator resource |

```sh
docker compose -f compose.shared-knowledge.yml config --quiet
docker compose -f compose.shared-knowledge.yml up --build --wait
```

## TLS and identity provider

The listeners speak HTTP on loopback. A production-like pilot terminates HTTPS
in a reverse proxy and forwards to `127.0.0.1:4790` and `127.0.0.1:4791`.
Publish `/.well-known/oauth-protected-resource/mcp` and
`/.well-known/oauth-protected-resource/admin` on the public HTTPS names.
Keep the operator endpoint on an operator-accessible network.

Local tests use synthetic introspection. Do not put real client secrets in the
repository. A live identity provider needs separate owner approval.

Use a single operator container per knowledge volume. Restart it before the
MCP listener when rebuilding the deployment. Exercise token introspection and
a knowledge query before opening the pilot to clients.

## Exercise a release

| Operator route   | Request body                                                    | Required group |
| ---------------- | --------------------------------------------------------------- | -------------- |
| `/admin/prepare` | `{areaId}`                                                      | Preparation    |
| `/admin/review`  | `{areaId, candidateId}`                                         | Publication    |
| `/admin/publish` | `{areaId, candidateId, expectedReleaseId, sourceInventoryHash}` | Publication    |
| `/admin/history` | `{areaId}`                                                      | Publication    |
| `/admin/audit`   | `{areaId}`                                                      | Publication    |
| `/admin/restore` | `{areaId, releaseId, expectedReleaseId}`                        | Publication    |

Publish is refused until the same candidate has a review bound to its current
inventory hash. A stale base produces a conflict.

## Local development

```sh
npm run test:shared-knowledge-pilot
```

The suite starts loopback listeners with synthetic introspection. It covers
area isolation, audiences, review-bound publication, four-eyes refusal,
conflict, restore, MCP queries, and fail-closed authentication. It does not
require Docker, a live identity provider, or an IBM i connection. Missing
`node:sqlite` fails this command.

## Evidenced checks and remaining operational work

Synthetic Node 22 tests and, when CI runs, Compose health checks provide the
current evidence. Live IdP introspection, TLS proxy configuration, volume
backup drills, and IBM i source collection remain planned operational checks.
