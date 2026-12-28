# Changelog

All notable changes to Zeus RPG PromptKit will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- optional shared-knowledge multi-user pilot with separate MCP read and
  operator listeners, SQLite release registry, and review-bound publication;
- prepared unpublished `0.3.0` identity remains distinct from the last
  published `v0.3.0-rc.2` release without authorizing a tag or publish.

## [0.3.0] - 2026-12-28

Stable Community release after the `0.3.0-rc.2` candidate. This cut promotes
the reviewed `main` surface since that candidate and aligns package identity,
changelog, release notes, and the generated tool catalog.

### Added

- process review receipt gate for evidence-backed process publication;
- confidential, local-only legacy source inventory and anonymized legacy
  evidence graph boundaries;
- reusable technical-evidence context, prompt review, policy gates, bundle
  receipts, replay checks, acceptance matrix, and bounded acceptance history;
- local contribution exchange controls for Project Intelligence;
- explicit read-only resource jobs, named local GUI environments, controlled
  session knowledge, case orientation, and local collaboration tasks.

### Changed

- local GUI reuse of analyzed data and simplified operator flow;
- native RPG I/O target resolution now records explicit uncertainty;
- fetched member identity and source integrity are verified before use;
- DB2 test-data export is batched and indexes are compacted;
- hermetic test runner and evidence reporting are bounded;
- runtime requirement is now Node.js 20.19 or newer, matching the patched
  parser and dependency engines;
- package metadata is aligned to the stable `0.3.0` version;
- the Release workflow marks a GitHub release as prerelease only when the
  version has a prerelease suffix.

### Fixed

- stale knowledge snapshots and unbounded retrieval;
- RPG scanner fixture line endings;
- resource benchmark assertion determinism;
- FTP download verification and unsafe listing names.

### Security

- production dependencies `parse5`, `glob`, and `basic-ftp` are patched to
  versions that clear the high-severity release audit gate;
- HTML session import loads the ESM-only `parse5` 8 parser through dynamic
  `import()` and revalidates publications asynchronously;
- development dependencies `ws` and transitive `cross-spawn` are patched;
- no credentials, customer data, private paths, or private system identifiers
  are introduced by these changes.

## [0.3.0-rc.2] - 2026-09-20

Release candidate for the next Community feature release. This cut keeps the
evidence-backed process and glossary surface and adds a fully neutral,
CLI-first display-file UI surface.

### Added

- neutral display-file UI migration guidance for agents and maintainers;
- canonical `display-ui-inspect` and `display-ui-edit` CLI/MCP discovery records;
- privacy-preserving terminology and source-boundary checks for the display-file
  UI extraction path.

### Changed

- display-file UI parsers, projections, editors, extractors, tests, and paths now
  use neutral terminology while preserving behavior;
- README, AI start guidance, migration notes, generated tool catalogs, and
  example artifacts are synchronized with the neutral command surface;
- package metadata is aligned to the `0.3.0-rc.2` release candidate;
- the unified public tree continues to expose the built-in modules and the
  read-only evidence workflows from the previous candidate.

### Security

- no credentials, customer data, private paths, or private system identifiers
  are introduced by this cut;
- public knowledge and shareable artifacts remain privacy-gated and evidence-first;
- release validation includes secret hygiene, portability, package, and audit
  checks.

## [0.3.0-rc.1] - 2026-09-10

Release candidate for the next Community feature release. This cut makes the
evidence-backed Business Process Intelligence surface discoverable and usable
from the CLI and public API.

### Added

- versioned business-process contracts and neutral process fixtures;
- deterministic process retrieval for `list`, `describe`, `query`, `impact`, and `diff`;
- reusable scoped Business Glossary / Legacy Vocabulary catalogs with explicit
  ambiguity handling and no-guess resolution;
- process-aware AI guidance with evidence, freshness, confidence, and unknowns
  preserved in answers.

### Changed

- README, AI session guidance, documentation navigation, and the generated tool
  catalog now lead agents through the CLI-first process and glossary routes;
- package metadata is aligned to the `0.3.0-rc.1` release candidate.

### Security

- public examples and documentation remain project-neutral and contain no
  credentials, customer data, private paths, or private system identifiers;
- process answers remain evidence-backed and fail closed for stale, unknown, or
  ambiguous knowledge.

## [0.2.0] - 2026-08-08

First non-beta Community release after the beta.5 freeze.

### Added

- documented Windows company-pilot workflow for Community and explicitly registered Commercial modules;
- documented safe transfer of signed licenses: only `license.json` and the matching public key leave the licensing environment.

### Changed

- promoted the reviewed `0.2.0-beta.5` Community baseline to the stable `0.2.0` package version.

### Security

- internal issuer scripts remain under ignored `.local/` paths and are excluded from the published package;
- no private signing keys, licenses, customer data, or internal paths are included in the Community release.

## [0.2.0-beta.5] - 2026-08-03

Agent-oriented Community beta after Tracks G and H0, with the zero-search MCP path,
capability-surface parity, and dependency security maintenance completed.

### Added

- live zeus.agent.bootstrap MCP tool and zeus://metadata/agent-bootstrap.json resource;
- stable CLI help JSON via zeus tools list --json and zeus tools describe name --json;
- goal-based zeus.workflow.suggest plans with real tool names and safety metadata;
- bounded MCP tool packs (default, local-evidence, remote-read, pi-status);
- PI agent fallback guidance and zeus://metadata/surface-parity.json.

### Changed

- synchronized agent-facing MCP/operator documentation and tool-catalog projections;
- upgraded pinned GitHub Actions used by the Community CI and release workflow.

### Fixed

- resolved the high-severity brace-expansion production dependency audit finding;
- preserved default MCP safety boundaries: no write, index, or live Package 09 expansion.

### Security

- production audit is clean with brace-expansion@5.0.9;
- release remains a prerelease and is not production certification of 0.2.0.

## [0.2.0-beta.4] - 2026-07-25

Public Community beta after Tracks B–E on top of the beta.3 ZPI baseline.

### Added

- commercial host loader operator UX: explicit `profile.commercial` fields
  (`module`, `modules`, `licenseDocumentPath`, `publicKeyPath`) with precedence
  CLI → env → profile; no marketplace or auto-discovery (`createHostZeus` /
  `registerCommercialModules`, `zeus profiles` display, config UI metadata).
- Project Intelligence depth (Track C): portable snapshot export package
  (`exportPortableSnapshotPackage` / `openPortableSnapshotPackage`), offline
  multi-program corpora fixtures (`listCorpora` / `materializeCorpus`), and
  explicit embeddings policy default **off** (storage opt-in only; Community
  ranking remains lexical-only per ADR-010).
- maintainer freeze-readiness package for a future `0.2.0` cut
  (`docs/maintainers/freeze-readiness-0.2.0.md`).

### Changed

- architecture ADR-009…013 bodies aligned from “ZPI-01 documentation baseline” language to
  **accepted + delivered** status, with delivery pointers and Track C notes (embeddings default off,
  portable export); architecture index status table refreshed.
- next-release checklist updated for post-beta.3 landings and freeze prep.

### Fixed

### Security

- no Package 09 reopen; live IBM i remains out of Community product path
- portable export continues to redact host paths and refuse path leakage
- embeddings remain disabled by default (ADR-010)

### Known Limitations (Beta)

- type checking currently covers the declared core contract subset, not the complete JavaScript
  repository;
- some legacy `no-unused-vars` exceptions remain outside the hardened paths;
- selected remote IBM i and Db2 behavior still requires environment-specific validation;
- experimental surfaces remain experimental as documented;
- Project Knowledge is not source of truth and does not compile, deploy, or execute live IBM i;
- this prerelease is **not** a production certification of `0.2.0`.

## [0.2.0-beta.3] - 2026-07-25

Public Community beta after Zeus Project Intelligence (ZPI) delivery and the commercial host loader.

### Added

- Project Intelligence Community baseline (contracts, SQLite store, content CAS, lexical search,
  snapshot/incremental engine, RPG analyzer, retrieval/context assembly);
- thin CLI/MCP Project Intelligence adapters (`zeus project-knowledge`, `zeus.project-knowledge.*`)
  with commercial capability present/absent behavior;
- explicit commercial module host loader (`createHostZeus` / `registerCommercialModules`) for
  operator-configured package path or name — no auto-discovery and no paid handlers in Community;
- ZPI hardening and benchmark evidence suites; public closure status documentation
  (`docs/knowledgebase/zpi-closure-status.md`);
- maintainer next-release checklist after beta.2.

### Changed

- README German/English sections aligned with shipped module registrar and ZPI delivery status;
- architecture ADR index status notes for delivered ZPI surfaces.

### Fixed

- release workflow attestation verification uses only `--signer-workflow` (current `gh attestation
verify` rejects combining it with `--signer-repo`).

### Security

- commercial loader fails closed on missing path/entry; absolute paths redacted in loader results;
- Project Intelligence non-claims and trusted-root policy remain fail-closed;
- published under the hardened single-artifact release workflow with checksum, SBOM, and
  build-provenance attestation (beta.2 historical attestation exception is **not** reused);
- production dependency tree pins `brace-expansion@5.0.8` (GHSA-mh99-v99m-4gvg; DoS via unbounded
  expansion).

### Known Limitations (Beta)

- type checking currently covers the declared core contract subset, not the complete JavaScript
  repository;
- some legacy `no-unused-vars` exceptions remain outside the hardened paths;
- selected remote IBM i and Db2 behavior still requires environment-specific validation;
- experimental surfaces remain experimental as documented;
- Project Knowledge is not source of truth and does not compile, deploy, or execute live IBM i.

## [0.2.0-beta.2] - 2026-07-12

Hardened beta with complete MCP test coverage, deterministic recursive test discovery, and Node-24-based CI actions.

### Fixed

- restored the full MCP server test suite;
- fixed MCP capability dispatch for checklist, QA and risk-assessment adapters;
- restored structured MCP payload and validation contracts;
- removed the MCP test exclusion;
- removed Windows-invalid tracked generated cache paths;
- repaired incomplete quality-hardening behavior.

### Added

- deterministic recursive test discovery;
- test-category integrity checking;
- omission and duplicate-classification failure gates;
- governed temporary test-exception validation;
- complete file-level test summaries;
- explicit core typecheck scope guard;
- repository portability checks.

### Changed

- hardened formatting, lint and typecheck commands;
- made failure propagation explicit;
- extended CI validation across Linux Node 20, Linux current LTS and Windows;
- made generated documentation checks leave tracked catalog files clean;
- updated GitHub Actions to supported Node-24-based implementations;
- hardened release consistency and artifact verification.

### Known Limitations (Beta)

- v0.2.0-beta.2 has no valid public build-provenance attestation: its immutable tag points to
  `6b0786becbb3d9044acc3b8628557fbb1a2c2f66`, while the checksum-verified published tarball is
  byte-identical to a build from `7345100964ed43166224e3b67847b036817554e5`; this is an accepted,
  publicly documented historical exception and the tag and assets remain unchanged;
- type checking currently covers the declared core contract subset, not the complete JavaScript repository;
- some legacy `no-unused-vars` exceptions remain outside the hardened paths;
- selected remote IBM i and Db2 behavior still requires environment-specific validation;
- experimental surfaces remain experimental as documented.

See [the release-integrity policy](docs/maintainers/release-integrity.md) for the exact hashes,
evidence, and mandatory future-release controls.

## [0.2.0-beta.1] - 2026-07-12

This is the first governed prerelease after completing the implementation pack (packages 01–13).

### Added

- Unified capability registry as the foundation for CLI, API, and MCP surfaces (packages 05, 08, 09).
- Investigation sessions with focus, search, provenance, and additive events (package 04 + 08).
- Full migration of analysis and review workflows (impact, risk, test generation, checklists, QA) through capabilities (packages 07, 08).
- MCP surface generated from capabilities (package 09) with safe default allowlist.
- Comprehensive CI quality and release gates: format, lint, typecheck, full test matrix (Linux/Windows, Node 20/LTS), package smoke, docs check (package 10).
- Golden corpus with measurable quality metrics (precision/recall proxies, unresolved, reproducibility, safe-sharing leakage) and evaluator (package 11).
- Canonical "evidence investigation golden path" documentation: 5-minute entry point + detailed tutorial covering question → analyze → investigate → impact/risk → generate → bundle → verify (package 12).
- Local offline `docs:check` smoke test for documentation and examples.
- `test:quality` and expanded test scripts.

### Changed

- Package description updated to "Evidence and Investigation Platform for IBM i — turn source, metadata and runtime evidence into reproducible, review-ready artifacts with humans in control."
- All core surfaces (CLI commands, MCP tools) now route through the capability registry where applicable.
- Documentation hub, quickstarts, and README aligned to the golden path and consistent safety-first language.
- Demo scripts extended to demonstrate the full investigation-to-bundle journey on the public mini-system.
- Tool catalog and generated docs kept up-to-date via generator.

### Fixed / Improved

- Numerous boundary, reproducibility, and safe-sharing tests strengthened.
- CI now enforces least-privilege, concurrency cancellation, and full gates on every PR and main push.
- Generated artifacts (catalogs, etc.) are always produced through their official generators.

### Known Limitations (Beta)

- Some advanced Db2 catalog and remote features are best-effort or require explicit profile/credentials.
- Certain investigation features (full remote xref, Display UI editing) remain experimental.
- MCP server is local-only (stdio transport); no remote transport in this release.
- The project does not yet publish to npm by default (GitHub prerelease + tarball is the supported distribution for beta).
- Versioned contracts are in place; some surfaces may evolve during the 0.2 beta series.

### Compatibility

- Node.js >= 20
- Java 11+ (for optional components)
- CLI, API (`require('zeus-rpg-promptkit/api')`), and MCP interfaces are the primary supported surfaces.
- All contracts from packages 01–12 are considered stable for this beta unless explicitly marked experimental in docs/tool-catalog.md.

### Security & Safety

- Default MCP allowlist remains least-privilege (read-mostly + explicitly gated write tools).
- `--safe-sharing` mode and redaction are the recommended path for any external sharing.
- No production writes or autonomous execution are performed.
- All tests and demos run without real IBM i credentials unless the user explicitly provides them.

See the [GitHub release](https://github.com/gzeuner/zeus-rpg-promptkit/releases) and `docs/` for full details.

## [0.1.0] - Earlier

Initial public development version with core analysis, investigation primitives, and safety model.
