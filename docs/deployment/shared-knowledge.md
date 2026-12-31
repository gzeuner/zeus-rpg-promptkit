# Shared project knowledge

Zeus can prepare project snapshots for several knowledge areas, review them against
an active release, and make approved releases available to multiple readers.
The Community snapshot engine builds the SQLite metadata and search index for
each candidate separately. Readers select the candidate through the active
release registry.

Community CLI, local MCP stdio, and the local GUI stay on the existing Node.js
20.19+ contract. The shared-knowledge pilot is a separate, explicitly enabled
runtime. It requires `node:sqlite` (`DatabaseSync`). On this tree that module
was proven on Node.js 22.13.0 and 22.18.0, and it is absent on Node.js 20.20.2.

## Architecture and data flow

```
approved local sources
        |
        v
operator listener  --prepare--> candidate snapshot + inventory hash
        |                         |
        |                       review (hash-bound)
        |                         |
        +---------publish/restore-+--> active release pointer
                                      |
                                      v
                               SQLite registry + snapshot volume
                                      |
                                      v
                               MCP read listener (status/query)
```

- One SQLite registry stores candidates, reviews, active releases, history, and
  the audit trail.
- Each knowledge area has its own source roots and `read` / `prepare` /
  `publish` groups.
- The MCP process opens the store read-only. Candidate files and the registry
  stay writable only for the operator process. The shared registry uses SQLite
  `DELETE` journal mode so a read-only volume can serve queries. Community
  snapshot stores keep `WAL`.
- Local Community workflows do not start these listeners.

## Roles

| Role     | Typical group  | Allowed operations                          |
| -------- | -------------- | ------------------------------------------- |
| Reader   | area `read`    | MCP `status` and `query` for that area      |
| Importer | area `prepare` | Prepare a candidate from configured sources |
| Reviewer | area `publish` | Review, publish, history, audit, restore    |

When `fourEyes` is enabled, the identity that prepared a candidate cannot
publish it. Missing or empty groups fail closed.

## Set up the service

Import `openSharedKnowledge` from `zeus-rpg-promptkit/project-intelligence`. Give
the service an absolute storage root and an operator-managed list of areas.

```js
const { openSharedKnowledge } = require('zeus-rpg-promptkit/project-intelligence');

const service = openSharedKnowledge({
  root: '/srv/zeus/knowledge',
  readOnly: false,
  fourEyes: true,
  areas: [
    {
      id: 'demo-area',
      trustedRoots: [{ rootId: 'demo-source', path: '/srv/zeus/demo-source' }],
      maxSourceUnits: 100,
      groups: {
        read: ['demo-readers'],
        prepare: ['demo-importers'],
        publish: ['demo-reviewers'],
      },
    },
  ],
});
```

The host resolves a verified principal as `{ subject, groups }`. Client
requests supply the area ID and query parameters. Authentication material stays
outside the snapshot store.

## Prepare, review, publish, and restore

1. `prepare(principal, { areaId })` analyzes the configured local source roots
   and returns a candidate ID, base release ID, and source inventory hash.
2. `review(principal, { areaId, candidateId })` records a review bound to that
   candidate and its inventory hash only after the inventory diff succeeds. A
   failed diff records no new review or review audit event, and a review against
   a stale base is refused. This call records the review; it is not a read-only
   preview.
3. `publish` requires the reviewed candidate, the matching
   `sourceInventoryHash`, and `expectedReleaseId` from the reviewed base. Use
   `null` for the first release. An unreviewed candidate, a stale base, or a
   four-eyes conflict is refused. The active pointer and audit event commit in
   one SQLite transaction.
4. Readers use `status` and `query`. A failed build leaves the current release
   available.
5. `restore` reactivates a previously published release in the same area when
   the caller has the publish group and supplies the expected current release
   ID. Restore writes its own audit entry.

Keep candidate and release directories available for active readers and
rollback. Set a retention procedure before recurring imports on a production
host.

## Backup and restore

Stop the operator writer, copy `shared-knowledge.sqlite` together with the
`areas/` snapshot directories, and keep the copy off the live volume. Restore
by replacing that pair while both listeners are stopped, then start the
operator listener before the MCP listener. Application-level restore of a
published release is the `/admin/restore` operation, not a file copy.

## Connect MCP clients

[Run the Docker pilot](shared-knowledge-pilot.md) to start the reader and the
operator listener.

`createSharedKnowledgeHttpHandler` from `zeus-rpg-promptkit/shared-knowledge-mcp`
is a read-only Streamable HTTP adapter. It supports
`zeus.shared-knowledge.status` and `zeus.shared-knowledge.query`. Preparation,
review, publication, and restore stay on the operator API. The local MCP stdio
profile remains a separate contract and uses no network.

## Security assumptions and known limits

- Authorization fails closed when identity, groups, issuer, audience, expiry,
  or scopes are missing or invalid.
- Request bodies are size-limited. Candidate paths must stay inside the
  configured storage root and must not be symbolic links.
- Secrets are not written to application logs. `/healthz` is unauthenticated
  and reports listener startup only.
- `node:sqlite` remains experimental in Node.js 22.
- A live identity provider, TLS termination, production backup drill, and IBM i
  collection are operational checks, not proven by the synthetic tests.
- Multi-user listeners start only when the operator enables the pilot. They do
  not open a network port from the Community CLI.
