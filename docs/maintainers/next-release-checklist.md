---
Title: Next Release Checklist
Description: Maintainer checklist for releases after the unified Apache-2.0 consolidation. Historical beta cut records remain below for provenance.
Last Updated: 2026-12-28
---

# Next release checklist (unified public package)

Prepared package version for this cut: **0.3.0** (not yet published).

Last published prerelease: [`v0.3.0-rc.2`](https://github.com/gzeuner/zeus-rpg-promptkit/releases/tag/v0.3.0-rc.2)
@ `f05a079…`. **Do not re-tag** `v0.3.0-rc.2`.

Last published stable: [`v0.2.0`](https://github.com/gzeuner/zeus-rpg-promptkit/releases/tag/v0.2.0)
@ `84822a6…`. **Do not re-tag** `v0.2.0`.

This checklist prepares public releases. Tag/publish still require the Release
`workflow_dispatch` after merge to `main`.

**Historical Track F freeze package:** [`freeze-readiness-0.2.0.md`](./freeze-readiness-0.2.0.md)
(`v0.2.0` is already published; the `0.3.0-rc.2` feature cut is closed below.)

## Next release target

| Candidate | Rationale                                                                         |
| --------- | --------------------------------------------------------------------------------- |
| `0.3.0`   | Stable follow-up after RC validation and owner approval                           |
| Hold      | Defer stable publication until candidate evidence and owner decision are complete |

### Architecture recommendation — 2026-12-28

**The owner accepted `0.3.0` as the stable cut, kept the multi-user
shared-knowledge pilot out of `0.3.0`, and accepted the Node.js 20.19 floor.
This change prepares the version identity, changelog, release notes, and
catalog. Do not tag or publish without a separate owner authorization.**

This is not a blanket feature freeze or a claim that the current CLI/MCP path is
unusable. The published prerelease remains `0.3.0-rc.2` until the Release
workflow is authorized. Package metadata on this cut is `0.3.0`.

The reviewed `main` tip before this readiness work is
`408e350b819649d3919b4c01ecc12d461c10be7e`. Its required CI checks from
2026-10-22 were green. Local accessibility fixes mentioned on 2026-09-27 later
landed through subsequent `main` integrations. The
[accessibility record](../architecture/gui-accessibility-walkthrough.md)
still distinguishes passing keyboard/browser-emulation checks from the owner's
informal smoke walkthrough. On 2026-09-27 the owner cancelled the formal
screenreader and visual high-contrast walkthrough for this release. It is no
longer a Hold reason; no formal screenreader pass or WCAG conformance is claimed.

#### Multi-user pilot decision

Two options were evaluated:

| Option | Meaning                                         |
| ------ | ----------------------------------------------- |
| A      | Include the multi-user pilot in `0.3.0`         |
| B      | Keep the multi-user pilot as a subsequent scope |

**Recommendation: B.**

The pilot lives only on `feature/zeus-mehrplatz-pilot` at
`da18a9de2bb3b925173dfca1ae8a12bdfd120c4c`. It is six commits ahead of `main`,
has no pull request, and has no GitHub check runs. It adds a new HTTP MCP
listener, an operator publication API, OAuth token introspection, Compose
secrets, and a shared SQLite volume. Those runtime paths need `node:sqlite`,
which is unavailable on Node 20.20.2, while Community CI still requires Node 20
jobs. Including the pilot now would mix an unreviewed network service, a Node
engine change, and unrelated fetch work into a stable cut. Synthetic loopback
tests passed on Node 22; Docker Compose, a live identity provider, and an
operational retention procedure were not validated for this assessment.

`0.3.0` can proceed from the already integrated `main` surface after the owner
stable-release decision. The pilot remains follow-on work: open a dedicated PR,
run CI including Node 20 behavior, exercise Compose and identity-provider
deployment, and keep it out of this release unless the owner explicitly expands
scope.

#### Local evidence on the readiness branch

The production audit on unmodified `main` failed
`npm audit --omit=dev --audit-level=high` because of high-severity `parse5`.
The readiness branch patches that release blocker and records the Node 20.19
floor required by the patched parser. After that patch, local Node 20.20.2
gates listed below passed. The owner-approved cut then prepares the `0.3.0`
version files, catalog, changelog, and release notes.

Exit criteria for reconsidering `0.3.0`:

- [x] Owner scope decision recorded (2026-09-27): formal screenreader/visual forced-colors walkthrough removed from this release's required checks; informal owner smoke walkthrough reported, not a formal accessibility pass.
- [x] Integrate the reviewed local changes from 2026-09-27; later `main` merges through `#365` closed that integration gap.
- [x] Record the multi-user pilot recommendation: keep it out of `0.3.0` unless the owner expands scope.
- [x] Obtain the owner's stable-release decision; a technical recommendation does not authorize publication. Owner confirmed `0.3.0` after review of `#371`.
- [x] Prepare the target version, changelog, release notes, and catalog, then pass `release:preflight -- --version 0.3.0`.
- [ ] Obtain authorization for this release's tag/publish workflow. Historical checked authorization below applies only to its named cut.

## Preflight (local)

```bash
npm run format:check
npm run lint
npm run typecheck
npm run test:discovery
npm test
npm run test:benchmark
npm run check:public-knowledge-claims
npm run docs:check
npm run check:repo-portability
npm run test:release-integrity
npm run package:smoke
npm run check:consolidated-hygiene
npm run demo:run
npm audit --omit=dev --audit-level=high
```

For a future cut, re-run all gates after the release-preparation commit and before dispatching the Release workflow.

When the version is bumped and CHANGELOG / release notes exist:

```bash
npm run release:preflight -- --version <target-version>
```

## Closed cut: 0.3.0-rc.2 (2026-09-20)

| Gate                    | Result                                                                                    |
| ----------------------- | ----------------------------------------------------------------------------------------- |
| Prep PR                 | [#347](https://github.com/gzeuner/zeus-rpg-promptkit/pull/347)                            |
| Release workflow        | [run 35531534610](https://github.com/gzeuner/zeus-rpg-promptkit/actions/runs/35531534610) |
| Tag / assets            | [`v0.3.0-rc.2`](https://github.com/gzeuner/zeus-rpg-promptkit/releases/tag/v0.3.0-rc.2)   |
| Source SHA              | `f05a0797460b9ade72879b32efbd0ec4e1f41123`                                                |
| Assets                  | tarball + SBOM + SHA256SUMS + attestation; fresh-download verification green              |
| Release type            | prerelease / release candidate                                                            |
| Credential/private scan | clean; no credentials or private runtime identifiers committed                            |

## Closed cut: 0.3.0-rc.1 (2026-09-10)

| Gate                    | Result                                                                                  |
| ----------------------- | --------------------------------------------------------------------------------------- |
| Prep PR                 | [#321](https://github.com/gzeuner/zeus-rpg-promptkit/pull/321)                          |
| Release workflow        | [#134](https://github.com/gzeuner/zeus-rpg-promptkit/actions/runs/34437307370)          |
| Tag / assets            | [`v0.3.0-rc.1`](https://github.com/gzeuner/zeus-rpg-promptkit/releases/tag/v0.3.0-rc.1) |
| Source SHA              | `7435637aa021fa62ee1882f1d77ad2f3d22188dc`                                              |
| Assets                  | tarball + SBOM + SHA256SUMS + attestation; fresh-download verification green            |
| Release type            | prerelease / release candidate                                                          |
| Credential/private scan | clean; no credentials or private runtime identifiers committed                          |

## Beta.5 cut (2026-08-03)

This cut contains Tracks G0-G5 and H0, plus dependency/security maintenance. The source SHA,
tag, assets, attestation, and Commercial pin are recorded here after the Release workflow and
Commercial re-pin complete.

## Closed cut: 0.2.0-beta.5 (2026-08-03)

| Gate                  | Result                                                                                      |
| --------------------- | ------------------------------------------------------------------------------------------- |
| Tag / assets          | [`v0.2.0-beta.5`](https://github.com/gzeuner/zeus-rpg-promptkit/releases/tag/v0.2.0-beta.5) |
| Source SHA            | `487cca7b06d287b7d5cb53024ca54747500dd584`                                                  |
| Assets                | tarball + SBOM + SHA256SUMS + attestation; fresh-download verification green                |
| Commercial pin        | Commercial PR #33; `487cca7…`; `overrides.brace-expansion=5.0.9`; gates green               |
| Full non-beta `0.2.0` | owner-gated                                                                                 |

## Content checklist (template for the next cut)

- [ ] `package.json` / `package-lock.json` version match target
- [ ] `CHANGELOG.md` has exactly one `## [<version>] - YYYY-MM-DD` section for the target
- [ ] `.github/RELEASE_NOTES_v<version>.md` exists
- [ ] Tool catalog regenerated if CLI surface or package version changed (`zeus docs:generate-catalog`)
- [ ] Public claims guard still green
- [ ] No private paths, secrets, customer data, or unapproved external-only code in the public tree
- [ ] Confidential legacy-source artifacts contain only anonymized inventory/evidence and remain ignored local state
- [ ] Release workflow builds **one** artifact and attests that artifact (no historical exception)
- [ ] `gh attestation verify` uses only one of `--signer-workflow` / `--signer-repo` (mutually exclusive)

## Owner gates (not automated)

- [x] Stable-release decision (`0.3.0` vs hold)
- [x] Confirm the multi-user pilot stays out of `0.3.0` unless scope is expanded
- [x] Confirm the Node.js 20.19 floor is acceptable for the stable cut
- [x] Tag + publish authorization via `workflow_dispatch` Release on `main` (Beta.5)
- [x] Commercial pin bump to the released Community SHA after the release commit is on `main` (Commercial PR #33)
- [x] Confirm beta.2 historical attestation exception is **not** reused
- [x] Confirm existing published tags (including beta.4) are **not** re-tagged

## Closed cut: 0.2.0-beta.4 (2026-07-25)

| Gate                    | Result                                                                                      |
| ----------------------- | ------------------------------------------------------------------------------------------- |
| Prep PR                 | [#258](https://github.com/gzeuner/zeus-rpg-promptkit/pull/258)                              |
| Tool-catalog fix        | [#259](https://github.com/gzeuner/zeus-rpg-promptkit/pull/259)                              |
| Tag / assets            | [`v0.2.0-beta.4`](https://github.com/gzeuner/zeus-rpg-promptkit/releases/tag/v0.2.0-beta.4) |
| Source SHA              | `6a4789a41e827bd82d97b54bb3346e3b4228b152`                                                  |
| Assets                  | tarball + SBOM + SHA256SUMS + attestation                                                   |
| Commercial pin          | commercial PR pins `6a4789a…`; `overrides.brace-expansion=5.0.8`                            |
| beta.2 exception reused | **no**                                                                                      |

### Notable delivered in 0.2.0-beta.4 (relative to beta.3)

- Commercial host loader UX: `profile.commercial` (#254)
- PI depth: portable snapshot export, corpora fixtures, embeddings default off (#255)
- ADR-009…013 body hygiene (#256)
- Freeze-readiness package + published status docs
- Tool catalog regenerated for beta.4; version-agnostic catalog tests (#259)

## Closed cut: 0.2.0-beta.3 (2026-07-25)

| Gate                    | Result                                                                                      |
| ----------------------- | ------------------------------------------------------------------------------------------- |
| Prep PR                 | [#251](https://github.com/gzeuner/zeus-rpg-promptkit/pull/251)                              |
| Attestation verify fix  | [#252](https://github.com/gzeuner/zeus-rpg-promptkit/pull/252) (`--signer-workflow` only)   |
| Tag / assets            | [`v0.2.0-beta.3`](https://github.com/gzeuner/zeus-rpg-promptkit/releases/tag/v0.2.0-beta.3) |
| Source SHA              | `f1b6f29b73e59089c2873146f65f277663e38a4b`                                                  |
| Commercial pin          | commercial main pinned that SHA; `overrides.brace-expansion=5.0.8`                          |
| beta.2 exception reused | **no**                                                                                      |

### Notable delivered in 0.2.0-beta.3

- Project Intelligence Community baseline (ZPI-02…08 engines)
- Thin CLI/MCP adapters + capability present/absent behavior (ZPI-11)
- Hardening/benchmarks/closure status (ZPI-12)
- Explicit commercial module host loader (`registerCommercialModules` / `createHostZeus`)
- Docs alignment (DE/EN README, architecture index, ZPI closure status)
- Hardened single-artifact release with checksum, SBOM, and build-provenance attestation
