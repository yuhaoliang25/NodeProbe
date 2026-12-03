# AI Instructions — NodeProbe

This is the mandatory AI handoff entry for this repository.

## 1. Read the upstream collaboration framework first

NodeProbe adopts [AI Collaboration Framework](https://github.com/yuhaoliang25/ai-collaboration-framework). Every new AI / Agent must independently read the current versions of:

- [Upstream Charter](https://github.com/yuhaoliang25/ai-collaboration-framework/blob/main/PROJECT_CHARTER.md)
- [Upstream AI instruction entry](https://github.com/yuhaoliang25/ai-collaboration-framework/blob/main/AI_INSTRUCTIONS/README.md)

Then load the relevant upstream workflow / skill for the current task. For incidents and CI failures, read the upstream [Debugging Skill](https://github.com/yuhaoliang25/ai-collaboration-framework/blob/main/AI_INSTRUCTIONS/skills/debugging/SKILL.md) and [GitHub Actions diagnostics Skill](https://github.com/yuhaoliang25/ai-collaboration-framework/blob/main/AI_INSTRUCTIONS/skills/debugging/github-actions-workflow-diagnostics/SKILL.md).

Do not rely on this summary as a replacement for the upstream current documents, and do not wait for the user to repeat the instruction.

## 2. NodeProbe project context

Before substantial work, read:

1. [PROJECT_CHARTER.md](../PROJECT_CHARTER.md)
2. [README.md](../README.md)
3. [worklog/architecture.md](../worklog/architecture.md)
4. [worklog/ai-maintainer.md](../worklog/ai-maintainer.md)
5. The relevant workflow YAML, scripts, tests and recent run artifacts.

The Charter defines project invariants. The architecture document explains why the data-flow boundaries exist. The maintainer log records operational lessons; it is not a substitute for current code or current run evidence.

## 3. Debugging GitHub Actions

For a reported failure:

1. Discover the latest run for the named workflow using GitHub's official workflow-runs API or an available authorized GitHub tool.
2. Inspect run ID, run number, attempt, head SHA, job and step results.
3. Identify the first failed step and read its complete logs; inspect diagnostic artifacts when useful.
4. Compare with the preceding successful run and nearby failures.
5. Trace the failure through the actual data-flow and code path. Do not assume the line that throws is the root cause.
6. Form and test competing explanations. Distinguish confirmed root cause from code-supported hypotheses.
7. Fix the shared invariant or boundary that allowed the failure, not only the observed example.
8. Add a focused regression test and run `npm run check` and `npm run lint`.
9. Re-run or dispatch the relevant workflow only when the available tool supports it and the operation is authorized. Read the new run back to verify; a successful write/dispatch request is not a successful workflow.

Do not rerun a costly or side-effecting workflow merely to obtain a green badge. Consider whether it publishes, writes persistent state, consumes external quotas or triggers downstream systems.

## 4. Code and architecture rules

- Prefer reusable helpers and tests over large inline shell/JavaScript blocks in workflow YAML.
- Validate data at boundaries: after independent candidate paths converge, before external tools consume generated configs, and before publishing releases.
- Keep endpoint identity, display labels, lifecycle state, observations and publication membership separate.
- When a validator can identify one invalid item unambiguously, isolate that item. When it reports a configuration-level error without an item index, preserve the full diagnostic and fail explicitly; never delete an arbitrary item.
- Do not silently swallow state-restore, parsing, validation or persistence failures when doing so changes the semantics of the run.
- Keep diagnostics bounded and useful: counts by category, first failure, stage and relevant IDs. Never log secrets or full credential-bearing payloads.
- Do not rewrite architecture or change publication semantics without documenting the reason and impact.

## 5. Verification and handoff

Before reporting completion, state:
- files and behavior changed;
- tests actually run and their results;
- workflow / production verification status;
- known uncertainty and remaining risks;
- whether durable architecture or operational documentation was updated.

Update existing architecture/worklog documents when a durable invariant, decision or failure lesson changes. Avoid copying chat transcripts into the repository.
