# AI maintainer log

> New maintainers: start with [PROJECT_CHARTER.md](../PROJECT_CHARTER.md), [README.md](../README.md), and [AI_INSTRUCTIONS/README.md](../AI_INSTRUCTIONS/README.md). The latter requires reading the current upstream AI Collaboration Framework before work.

## GitHub Actions run inspection

When diagnosing NodeProbe, the AI maintainer should inspect recent GitHub Actions runs before proposing a code change. The repository's workflow runs are public and recent runs can be queried directly from GitHub Actions.

Recommended diagnostic order:

1. Inspect the latest runs for `Update free nodes`.
2. Compare the latest failed run with the immediately preceding successful run.
3. Inspect the failed job's logs and identify the first concrete error, rather than inferring from the final workflow status.
4. If a failure occurs after a major processing stage has already succeeded, preserve those successful results and fix only the failing stage.
5. Record the run number, run ID, head SHA, failed step, and concrete error in this log before or together with the fix.

GitHub's workflow-run API supports listing recent runs and retrieving workflow/job logs; use those sources when available instead of relying only on the user's description.

## 2026-09-22 run #37

- Run ID: `35690958213`
- Head SHA: `2f717e109b1974d2c3c60ce3cedfe9274398c17c`
- Result: failure
- Earlier run #36: successful
- Run #36 ID: `35688545263`
- Run #37 reached the stability stage successfully:
  - provisional Best: 47
  - stability pass: 17
  - final Best: 17
- The actual failure happened later in `npm run best-audit`.
- Error: `ReferenceError: st is not defined`
- Cause: `generate-best-audit.js` referenced `st` in the audit result object without defining the stability record for the current node.
- Fix commit: `46120026810d19216b3a1fc6da645292a507d37d`
- Fix: resolve stability evidence with fingerprint first and node-name fallback, then expose it as `st` to the audit result.

Important: run #37 demonstrates that the previous stability-matching fix worked: the final Best set was 17 rather than being incorrectly reduced to zero. The remaining failure was diagnostic/audit-only and occurred after subscription generation.

## Fast preflight checks

Every workflow run now performs two lightweight JavaScript checks immediately after `npm install`:

- `npm run check`: Node's built-in parser check for every `scripts/*.js` file. This catches syntax/parse errors without executing the scripts.
- `npm run lint`: ESLint's `no-undef` rule. This catches basic undeclared-variable errors such as the `st is not defined` bug from run #37.

The distinction matters: `node --check` alone cannot catch `ReferenceError` cases caused by a syntactically valid but undeclared variable. The lint check is therefore included as the second layer. These checks run before discovery, network probing, Mihomo installation, and other expensive work.

## Operating principle

A recent workflow failure should be treated as runtime evidence. Do not diagnose from source code alone when a recent run is available. Always check the latest run logs, especially when the user reports simply that a run "failed".

## 2026-09-22 — Relay / Landing pool architecture

NodeProbe now has a planned second-stage view derived only from Best:

- Relay Pool = Best ∩ China-side reachable
- Landing Pool = the remaining Best nodes

The design intentionally reduces the problem dimension. Best already supplies the outbound/landing-quality assumption; the China-side probe adds only the missing user-network reachability dimension.

China-side reachability must have its own persistent history and evolution. A node that temporarily disappears from the current reachable set must not immediately lose its historical relay status.

Historical reliable relays are not permanently trusted. They must be deliberately sampled again because the China-side network path can change over time. Sampling should mix new/unknown Best nodes, current relays, historical stable relays, and recently failed relays.

The observation agent should run locally on the user's China machine, preferably as a systemd service/timer. The preferred control flow is pull Best → probe locally → persist/submit observations. GitHub should not depend on inbound remote triggering of the China machine.

The first probe should measure China → Node reachability rather than China → Node → Internet, so failures remain attributable to the new reachability dimension.

## 2026-12-02 — Run #367: duplicate proxy display name

- Run #367 (ID `46846305139`, commit `a114d180789b49a412853139249d462c0a0531d9`) failed at `Validate Mihomo config`.
- The exact Mihomo error was `proxy 🇩🇪 德国 | DEU #7 is the duplicate name`; the validator then emitted a generic “without an identifiable proxy index” error because it only understood `proxy N:` failures.
- Run #366 (ID `46630731042`) failed at the same step with the same duplicate-name class.
- Both runs passed preflight JavaScript checks, B2 state restore, source discovery/fetch, candidate building and Mihomo installation. This rules out those earlier stages as the immediate failure boundary.
- Run #367 assembled 1,550 candidates, including 50 DEAD rechecks. The DEAD-recheck path reconstructs proxies directly from persistent pool records and appends them after normal candidate selection. Before this fix, final candidate assembly had no shared name-uniqueness pass after all paths converged.
- Structural correction: enforce deterministic unique display names at the final candidate boundary; retain a second guard immediately before isolated Mihomo config generation; test collision handling including generated-suffix collisions; and report non-index Mihomo configuration errors explicitly instead of treating them as unidentified proxy-index errors.
- The duplicate-name error is confirmed. The precise pair of colliding candidate records was not preserved in the old artifact, so attributing the observed pair specifically to a DEAD recheck remains a code-supported root-cause explanation rather than a recovered record-level proof.


## 2026-12-03 — Fast-check coverage audit

The original `node --check scripts/*.js` form does not iterate over every expanded filename: Node checks the first script and treats later paths as arguments. The original command also omitted nested `scripts/lib/*.js` modules. The lint command likewise originally covered only top-level scripts.

The preflight now:
- loops over every `scripts/*.js` and `scripts/lib/*.js` file and invokes `node --check` separately;
- runs the focused proxy-name and Mihomo-error-classification regression tests;
- lints both top-level scripts and shared library modules.

This is a verification-coverage correction, not the direct cause of Run #367. The old workflow did run ESLint on top-level scripts, but nested shared helpers were outside that lint target.


## 2026-12-03 — B2 restore must fail closed for authoritative state

A workflow audit found that all 12 B2 restore steps used `continue-on-error: true`. A transient download/authentication failure could therefore be mistaken by downstream scripts for a missing/empty state file; several consumers intentionally fall back to empty objects when parsing fails. If the run later succeeded, that empty state could be uploaded over authoritative B2 memory.

Correction:
- Required persistent files now fail the workflow immediately when B2 restore fails.
- A pre-processing validation step parses each required JSON file and checks its top-level schema before discovery or asset maintenance starts.
- `ip-geolocation.json` remains an optional rebuildable cache; a missing cache warns, and a malformed local cache is discarded for regeneration.
- `country-pool.json` is generated from current data and is not read by the workflow's business logic, so it is no longer restored. It remains a generated output and is still saved/pruned as before.

This follows the state-storage design distinction between authoritative memory and rebuildable cache. It prevents a restore problem from silently turning into a state reset.


## 2026-12-03 — CI verification

Added a lightweight `NodeProbe CI` workflow for code/workflow/package changes. It installs from the lockfile with `npm ci --ignore-scripts`, runs the complete syntax/regression suite and lints both top-level scripts and shared libraries.

Run #2 (ID `47004845555`, head commit `6ce64c939f7fe9645ba33690f04f8717fe504882`) completed successfully:
- locked dependency installation: success;
- syntax and regression checks: success;
- lint: success.

The logs explicitly show the proxy-name, Mihomo error-classification and restored-state validation tests passing. This verifies the code-level changes. It does not yet verify a full scheduled `Update free nodes` execution against live B2 state and real Mihomo.


## 2026-12-03 — Candidate workload log counted planned capacity, not actual allocation

Run #366 and #367 both printed a detailed allocation of 600 maintenance + 900 exploration candidates, but the later `workload` summary incorrectly reported 1,500 maintenance + 0 exploration. The summary recomputed counts from total due inventory and candidate capacity instead of reporting the actual selected arrays. It also reported the maximum possible DEAD recheck count rather than the number actually appended after deduplication.

The summary now records actual counts at each selection boundary:
- maintenance selected;
- exploration selected;
- DEAD rechecks actually appended;
- current-run candidates actually retained;
- total selected.

This is an observability correction: diagnostic summaries must describe what the program actually did, not what the configured capacity could have allowed.


## 2026-12-03 — Cross-run comparison and upstream feedback

A second inspection of Run #366 confirmed that it was not merely the same broad error class: it reported the same exact duplicate display name (`🇩🇪 德国 | DEU #7`) and the same workload composition as Run #367 (1,500 candidates plus 50 selected DEAD rechecks; 4,583 DEAD rechecks due). The old diagnostic artifacts do not preserve the two colliding candidate records, so the exact pair and its source remain unproven. The final-boundary normalization is intentionally source-agnostic and protects against collisions from any candidate path.

Reusable lessons were fed back to the upstream AI Collaboration Framework:
- enforce global invariants after independent data paths converge;
- separate authoritative persistent state from rebuildable caches and fail closed on required-state restore errors;
- verify the real coverage semantics of CI commands and include nested modules / workflow YAML;
- log actual selected/completed counts rather than infer them from capacity or due totals.


## 2026-12-03 — CI run #5 after workload-log correction

NodeProbe CI run #5 (ID `47005113261`, commit `0b5d65b542b29d1c4a24ff19c400f8dd6003512a`) completed successfully after the candidate workload counters were corrected. Dependency installation, syntax/regression checks and lint all passed. The workflow-YAML validator parsed every workflow in `.github/workflows/`, including `update.yml`, `china.yml` and the new lightweight `ci.yml`.

This remains code-level verification. A full scheduled/manual `Update free nodes` run is still required to validate the restored production B2 state and the live Mihomo execution path.


## 2026-12-03 — Run #368: discovery queue serialization defect exposed by restore validation

Run #368 (`47009596698`, head `ac51bbd7223fd3e4d485f8a11df09529a9bb5480`) stopped at `Validate restored persistent state`. B2 downloads themselves succeeded. All required state files through `node-pool.json` parsed; `data/node-discovery-queue.json` failed at line 99408, column 2 with an unexpected non-whitespace character after the JSON root.

Root cause was confirmed in both queue write sites in `scripts/build-subscriptions.js`: the source used a double-escaped `\\\\n` string, which writes literal backslash+n after the JSON document instead of a real newline. The same code path also had an empty `catch {}` around queue parsing, silently replacing a corrupt authoritative backlog with an empty queue. A similar catch around Node Pool merge logged the failure and continued with an incomplete inventory.

Corrections:
- Both discovery-queue write sites now append a real newline.
- Restore parsing has a narrowly scoped compatibility migration: only the known literal backslash+n suffix on `node-discovery-queue.json` may be removed, and only if the remaining document parses and passes the required schema. Arbitrary malformed JSON and all other files remain fail-closed.
- The validator reports whether it repaired the queue. The workflow immediately uploads the repaired queue to B2 before discovery begins, so the migration is durable even if a later stage fails.
- Candidate building no longer silently discards a malformed queue or continues after a Node Pool merge failure.
- B2 version pruning now runs only after the complete job succeeds. Run #368 demonstrated that the previous `if: !cancelled()` allowed destructive pruning to run after an earlier validation failure; it pruned 31 older versions from several China objects even though the Global run never reached asset generation.

A separate output writer in `generate-best-audit.js` had the same double-escaped newline issue for Markdown reports and was corrected in the same audit.

Verification:
- NodeProbe CI #13 passed after the migration/parser/workflow changes.
- NodeProbe CI #14 passed after the audit-report newline fix.
- NodeProbe CI #15 is running after the fail-closed queue/Node Pool changes; its syntax and regression test step has passed, lint is pending at the time of this note.
- A full production Update free nodes run is still required to verify the live B2 migration and subsequent pipeline.


CI #15 (Run ID `47010402466`, commit `3d4743276f9b549ed93abf57077162db67dcba5a`) has now completed successfully. Locked dependency installation, full syntax/regression checks and lint all passed after the fail-closed queue and Node Pool changes. The full production workflow has not yet been rerun against B2, so the one-time queue migration and its immediate B2 upload remain pending live verification.
