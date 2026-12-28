# Zeus RPG PromptKit `0.3.0`

Stable Community release after the `0.3.0-rc.2` candidate.

## Highlights

- evidence-backed Business Process Intelligence, process queries, and scoped
  Business Glossary / Legacy Vocabulary remain the CLI-first public surface;
- neutral display-file UI inspection, projection, round-trip checks, and
  validated editing stay on the canonical command names from `0.3.0-rc.2`;
- process publication now requires a review receipt, and technical-evidence
  context, prompt review, policy gates, and bundle receipts keep generated
  artifacts reviewable;
- local GUI reuse, named environments, controlled session knowledge, and
  collaboration tasks stay local and operator-gated;
- the runtime floor is Node.js 20.19 or newer.

## Safety and scope

- confidential legacy-source inventories remain local-only and anonymized in
  shareable evidence;
- fetched member identity and source integrity are verified before use;
- write, index, and live IBM i paths remain explicit and operator-gated;
- public knowledge and shareable artifacts remain privacy-gated.

## Verification

The release workflow validates the exact `main` commit, runs the full
quality/test/audit gates, builds one tarball, emits a CycloneDX SBOM and
SHA256SUMS, verifies build provenance, and verifies the published assets from
a fresh download.

Install from the GitHub release tarball after publication:

```bash
npm install https://github.com/gzeuner/zeus-rpg-promptkit/releases/download/v0.3.0/zeus-rpg-promptkit-0.3.0.tgz
```
