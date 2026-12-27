# Run a shared knowledge pilot

The [shared knowledge service](shared-knowledge.md) has two Docker entry points.
The MCP listener serves search and status on port 4790. The operator listener
prepares, reviews, publishes and restores releases on port 4791. The listeners
share a SQLite registry and snapshot volume. Only the operator listener mounts
the source directories and can write to the snapshot volume.

## Configure identity and inputs

1. Copy [the example configuration](../../config/shared-knowledge-pilot.example.json)
   to an operator-managed location. Configure the HTTPS issuer, its
   [OAuth token introspection endpoint](https://www.rfc-editor.org/rfc/rfc7662),
   and separate introspection clients. Configure the fully qualified public
   resource URLs ending in `/mcp` and `/admin`.
2. Set the token audience to the exact resource URL and issue the scopes
   configured under `mcp.requiredScope` and `admin.requiredScope`. The
   introspection response must supply `active`, `iss`, `aud`, `exp`, `scope`,
   an opaque `sub`, and the verified `groups` array. Use each area's groups to
   grant reading, preparation, and publication independently. For a test with
   separate duties, assign preparation and publication to different identities.
3. Give each area a directory of approved sources under the configured host
   source directory. Use an isolated copy with a fixed revision for each
   import. An IBM i collection process can refresh that copy with a read-only
   profile before the operator prepares a candidate.
4. Put the configuration and the two introspection secrets outside the build
   context or under the ignored `.local/` directory. Make each file readable
   to the intended service user inside the container. File-backed Compose
   secrets use the source file's access permissions.

Set the following environment variables for Compose.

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

The Compose file publishes both listeners on the host's loopback interface.
Route the configured HTTPS resource URLs and each listener's
`/.well-known/oauth-protected-resource` path through a TLS reverse proxy.
Keep the operator endpoint on an operator-accessible network. Use a single
operator container per knowledge volume in the pilot. Restart it before the
MCP listener when rebuilding the deployment. The health endpoint checks
listener startup. Exercise token introspection and a knowledge query before
opening the pilot to clients.

The MCP container mounts the shared volume read-only. The service authorizes
and resolves every query against the active release for its area. The volume
also holds candidate snapshots and should stay accessible only to the two
services. Keep the volume when restarting or updating containers.

## Exercise a release

Obtain access tokens from the configured identity provider and send them in
the `Authorization: Bearer` header. The operator uses JSON POST requests on
the configured operator URL. The MCP client connects to the configured
`/mcp` URL and uses `zeus.shared-knowledge.status` or
`zeus.shared-knowledge.query`.

| Operator route   | Request body                                                    | Required group in the selected area |
| ---------------- | --------------------------------------------------------------- | ----------------------------------- |
| `/admin/prepare` | `{areaId}`                                                      | Preparation                         |
| `/admin/review`  | `{areaId, candidateId}`                                         | Publication                         |
| `/admin/publish` | `{areaId, candidateId, expectedReleaseId, sourceInventoryHash}` | Publication                         |
| `/admin/history` | `{areaId}`                                                      | Publication                         |
| `/admin/restore` | `{areaId, releaseId, expectedReleaseId}`                        | Publication                         |

Use the reviewed candidate's base release ID as `expectedReleaseId`, with
JSON `null` for the first publication. A stale base produces a conflict.
Review the new base and prepare a fresh candidate before retrying. To restore
a published version, send that version's release ID and the currently active
release ID. Check the release ID in the MCP result and in operator history.

## Test locally

```sh
node --test tests/shared-knowledge-pilot.test.js
```

The test starts two real loopback listeners and supplies synthetic introspection
responses. It covers denial across areas, the separate operator and reader
audiences, review, publication, conflict, failed import, restore and MCP queries.
It does not require Docker, a live identity provider or an IBM i connection.
