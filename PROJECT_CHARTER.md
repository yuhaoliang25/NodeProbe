# PROJECT CHARTER — NodeProbe

> This is the authoritative statement of NodeProbe's purpose and non-negotiable architecture. New maintainers and AI agents must read it before changing code.

## 1. Mission

NodeProbe builds and maintains its **own persistent proxy-node asset pool**. Public repositories, subscriptions and feeds are discovery inputs; they are not the product and do not own the lifecycle of the nodes they publish.

The long-term system is an evidence-driven inventory-maintenance pipeline:

```
External sources
  → discovery and fetch
  → endpoint identity / validation
  → bounded observation workloads
  → persistent node lifecycle and history
  → quality / capability selection
  → generated subscriptions and client configurations
```

The goal is not merely to collect the largest number of currently published nodes. It is to discover, identify, test, retain, maintain and select endpoints over time, while preserving useful historical evidence when sources rotate or disappear.

## 2. Main system boundaries

- **Global discovery and probing:** GitHub Actions discovers public sources, fetches candidates, validates/probes them, and maintains the Global Node Pool.
- **China-side asset maintenance:** the China machine performs China-network measurements and updates its own persistent asset pool. GitHub Actions publishes the resulting release.
- **B2:** authoritative runtime-state and release transport for large or persistent data. Git stores code, architecture, worklogs and intentionally published subscriptions.
- **GitHub Actions:** orchestration, scheduled work, validation, diagnostics and publication. A green workflow is not itself proof that every downstream consumer can use the generated data.

The current architecture and detailed data-flow decisions live in [worklog/architecture.md](worklog/architecture.md). It is the primary technical design document and should be updated when durable architecture changes.

## 3. Non-negotiable design principles

1. **Sources are not assets.** A source can disappear or rotate its list without deleting a known node or erasing its history.
2. **Endpoint identity is not display name.** Endpoint fingerprints identify assets; proxy names are human-facing labels and must be unique within every generated Mihomo `proxies` collection.
3. **All candidate paths must converge before final invariants are enforced.** Maintenance, discovery, DEAD rechecks and retained current-run candidates must receive the same final validation.
4. **Observation is not publication.** Current-run measurements must not leak into a client release whose declared snapshot predates those measurements.
5. **Persistent state must be recoverable and replay-safe.** Required B2 state restore and schema validation fail closed; only explicitly rebuildable caches may degrade. Observation batches, asset updates and releases must avoid duplicate application and partial replacement of the last valid release.
6. **Selection layers do not own asset identity.** Stable, Best, ChatGPT, Sticky and experimental Pair membership are derived views with their own criteria; they must not silently redefine the underlying asset lifecycle.
7. **Diagnostics are part of the system.** Important stages must expose counts, categories, failure boundaries and useful artifacts. A generic final error must not hide the first actionable error.
8. **Fail safely.** A malformed candidate should be isolated when it can be identified unambiguously. Do not silently delete arbitrary candidates or publish a partial/invalid client configuration.

## 4. Data and security boundaries

- Never commit B2 application keys, GitHub tokens, passwords, cookies, private keys or other credentials.
- Treat external node definitions and their credentials as untrusted input.
- Do not commit large runtime histories or raw observation batches unless the architecture explicitly requires it.
- Preserve the last known valid publication when a new build or validation fails.
- Distinguish temporary diagnostics, persistent state, generated public subscriptions and source code.

## 5. AI collaboration and upstream framework (required)

This project adopts [AI Collaboration Framework](https://github.com/yuhaoliang25/ai-collaboration-framework) as its cross-project collaboration methodology.

Every new AI / Agent taking over this repository must independently discover and read the current upstream:
1. [Upstream PROJECT_CHARTER.md](https://github.com/yuhaoliang25/ai-collaboration-framework/blob/main/PROJECT_CHARTER.md)
2. [Upstream AI_INSTRUCTIONS/README.md](https://github.com/yuhaoliang25/ai-collaboration-framework/blob/main/AI_INSTRUCTIONS/README.md)
3. The relevant upstream workflows and skills for the task, especially long-term project work and debugging.

Do not wait for the user to repeat this instruction in later conversations. The upstream framework governs general collaboration practice; this Charter and NodeProbe's architecture documents govern project-specific goals, facts and technical constraints.

## 6. Maintainer expectations

Before changing code:
- inspect this Charter, [README.md](README.md), [AI_INSTRUCTIONS/README.md](AI_INSTRUCTIONS/README.md), and relevant architecture/worklog documents;
- inspect the current branch/commit and the actual workflow run, job, step and logs when debugging Actions;
- compare the failing run with a nearby successful or earlier failing run where useful;
- distinguish observed facts, hypotheses and confirmed root causes.

After changing code:
- add regression tests for the failure mechanism and the invariant it violated;
- run the available fast checks and relevant focused tests;
- verify the resulting workflow or deployment when the required execution capability is available;
- update architecture/worklog documents when durable decisions or operational lessons change;
- state what was and was not verified.

Prefer fixing shared boundaries and invariants over accumulating one-off exceptions. Do not refactor unrelated subsystems merely because they are nearby; explain and stage broader changes when they carry independent risk.
