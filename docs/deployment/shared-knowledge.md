# Shared project knowledge

Zeus can prepare project snapshots for several knowledge areas, review them against
an active release, and make approved releases available to multiple readers.
The Community snapshot engine builds the SQLite metadata and search index for
each candidate separately. Readers select the candidate through the active
release registry.

## Set up the service

Import `openSharedKnowledge` from `zeus-rpg-promptkit/project-intelligence`. Give
the service an absolute storage root and an operator-managed list of areas. Each
area declares its explicit source roots, an optional `maxSourceUnits`, and the
identity-provider group IDs for `read`, `prepare`, and `publish`.

The following configuration names are synthetic. Replace the source and storage
directories through deployment configuration.

```js
const { openSharedKnowledge } = require('zeus-rpg-promptkit/project-intelligence');

const service = openSharedKnowledge({
  root: '/srv/zeus/knowledge',
  readOnly: false,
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

The process that builds candidates needs access to its configured source roots
and write access to shared storage. Open the reader with `readOnly: true`, the
default. Provide filesystem isolation so the reader and its clients have no
write access to the release registry or candidate directories. Keep authentication
and identity-provider configuration outside the snapshot store. The host resolves
a verified principal as `{ subject, groups }` with an opaque subject ID and
group IDs from the identity provider. Client requests supply the area ID and
query parameters.

## Prepare, review, and activate

1. A manual or scheduled import invokes `prepare(principal, { areaId })`. It
   analyzes the configured local source roots and returns a candidate ID, base
   release ID, and source inventory hash. An IBM i collection process can prepare
   the local input separately with its read-only profile.
2. A reviewer invokes `review(principal, { areaId, candidateId })` and checks the
   changed sources and counts. Each list shows up to 100 entries. The counts
   describe the full source diff.
3. The reviewer invokes `publish` with `areaId`, `candidateId`, the reviewed
   `sourceInventoryHash`, and `expectedReleaseId` from the reviewed base. Use
   `null` for the first release. If another release became active in the meantime,
   prepare and review a new candidate. The active pointer and audit event are
   committed in one SQLite transaction.
4. Readers use `status` and `query`. Responses identify the release, snapshot,
   source inventory and publication time. A failed build leaves the current
   release available. A reviewer can use `history` and `restore` to activate a
   previously published release in the same area, using the expected current
   release ID. Restore creates its own audit entry.

Give each area only material approved for that audience. Keep candidate and
release directories available for active readers and rollback. Storage grows
with the snapshots retained on disk. Set a retention procedure before recurring
imports are enabled on a production host.

## Connect MCP clients

[Run the Docker pilot](shared-knowledge-pilot.md) to start the reader and the
operator listener with a configured identity provider.

`createSharedKnowledgeHttpHandler` from `zeus-rpg-promptkit/shared-knowledge-mcp`
is a read-only Streamable HTTP adapter for an authenticated host. Mount it at
the host's MCP endpoint and pass a read-only service and an `authenticate` callback. The callback validates the request
through the host identity service on every call. Deploy TLS, request time
limits, and any OAuth resource discovery at the host boundary. The adapter
supports `zeus.shared-knowledge.status` and `zeus.shared-knowledge.query`.
Candidate preparation, review and activation stay on the operator service API.

The shared service and the local MCP stdio profile can be tested independently.
The local profile uses no network. A live identity provider and an IBM i
connection are deployment inputs.
