# NodeProbe

NodeProbe discovers public proxy sources, validates and probes candidate endpoints, maintains a persistent Node Pool, and publishes selected subscriptions and client configurations.

**The product is NodeProbe's own long-lived asset inventory—not a snapshot of whichever nodes happen to appear in public feeds today.**

## Start here

1. [PROJECT_CHARTER.md](PROJECT_CHARTER.md) — mission, architecture invariants, security boundaries and maintainer expectations.
2. [AI_INSTRUCTIONS/README.md](AI_INSTRUCTIONS/README.md) — mandatory AI handoff and debugging workflow.
3. [worklog/architecture.md](worklog/architecture.md) — detailed system architecture, data-flow boundaries and design decisions.
4. [worklog/ai-maintainer.md](worklog/ai-maintainer.md) — operational diagnosis notes and important failure history.

## Main workflows

- [NodeProbe CI](.github/workflows/ci.yml): lightweight push / pull-request checks for syntax, regression tests and lint.
- [Update free nodes](.github/workflows/update.yml): Global source discovery, candidate allocation, validation, probing, pool maintenance and Global subscription generation.
- [Publish China results](.github/workflows/china.yml): verifies and publishes the latest China-side release from B2.

Runtime state and release artifacts are primarily stored in Backblaze B2. Git tracks source code, architecture/worklogs and intentionally published subscriptions/configurations.

## Local checks

Requires Node.js 22 or compatible and npm dependencies:

```bash
npm install
npm run check
npm run lint
```

The fast checks include parser checks, focused regression tests and basic undefined-variable linting. They do not replace a real GitHub Actions run or a China-machine deployment check.

## Important design boundaries

- Source membership is discovery evidence, not asset ownership.
- Endpoint fingerprints identify nodes; display names must be unique in generated Mihomo configurations.
- Observation and publication use separate state boundaries.
- Global and China asset lifecycles are independent.
- A failed new run must not corrupt the last valid published release.

See the Charter and architecture document before changing these boundaries.
