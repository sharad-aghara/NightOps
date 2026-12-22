# Hackathon qualification and evidence matrix

> Historical planning matrix retained below. For the recovered implementation,
> current commands and actual qualification results, use
> [recovery-qualification.md](recovery-qualification.md). In particular, the graph
> contains one Omega Detective model agent and a Tirion Mechanic, not two Gemini
> audit agents. UNVERIFIED entries below are not submission passes.

## Submission boundary

NightOps' submission is an autonomous **repository regression monitor**: two Gemini
runtime agents through Omega investigate and audit repository regressions, with the
actual Tirion CLI performing constrained edits and host-owned checks verifying them.
This describes the new runtime's intended architecture; its end-to-end evidence is
**UNVERIFIED pending implementation verification**. A developer's coding assistant
is not one of these runtime agents, and Omega tool nodes are not Gemini agents.

The new cart regression is deliberately seeded in a sample. It must not be presented
as an external production incident. The prior NOPS-006A arithmetic repair is retained
as historical integration evidence, not relabeled as a new cart experiment.

Spring Boot / Prometheus performance work is **DEFERRED, not discarded**. Its source,
NOPS-006B artifacts, and all NOPS-006A docs/artifacts remain available. Deferred work
is not a hackathon qualification pass.

## Status definitions

- **IMPLEMENTED**: inspected executable implementation exists; this alone says
  nothing about a successful execution.
- **OFFLINE PASS**: an identified local test/check actually passed without relying on
  a live provider. Mocks validate contracts, not real provider behavior.
- **LIVE PASS**: actual provider/CLI execution and the required independent checks
  passed, with inspectable records tied to that run.
- **BLOCKED**: a prerequisite or observed failure prevents qualification. Preserve
  the failure; do not silently convert it to a pass.
- **UNVERIFIED**: not yet demonstrated or reviewed for this submission. Missing
  evidence, a planned command, or somebody else's historical test count is not a pass.
- **DEFERRED**: retained work outside this submission's current execution scope.

## Matrix

The new runtime, shift, checkpoint, and CI rows start UNVERIFIED. Update only with
actual results, exact evidence paths, and the revision to which those results apply.
Historical PASS labels below are explicitly scoped to NOPS-006A, not the current
checkout's future behavior or new monitor's qualification.

| Requirement / capability | Implementation | Offline evidence | Live / operational evidence | Blocker or next proof required |
| --- | --- | --- | --- | --- |
| Repository regression monitor using the new seeded cart sample | UNVERIFIED | UNVERIFIED | UNVERIFIED | Inspect `src/repository/incident.ts` and prove real failure detection; planned exports are `prepareRegressionDemo` and `runRepositoryIncident`. Do not count the old arithmetic run as this proof. |
| Two distinct Gemini runtime agents through Omega | UNVERIFIED | UNVERIFIED | UNVERIFIED | Capture both real agent-node executions, requested/reported model identities, trace/run IDs, and validated outputs. A single live smoke or two tool nodes is insufficient. |
| Genuine Omega provider invocation (historical NOPS-006A) | IMPLEMENTED: `src/live-model.ts`, `src/live-smoke.test.ts` | Historical offline checks reported in NOPS-006A report; not rerun by this document | **LIVE PASS — historical**: `artifacts/nops006a/live-configured/omega-live.json`, succeeded model step and exact requested response | Does not prove the new two-agent runtime. Earlier failed configuration remains in `artifacts/nops006a/live/omega-live.json`. |
| Genuine Omega → Tirion repair tool integration (historical NOPS-006A) | IMPLEMENTED: `src/workflows/repair.ts`, `src/adapters/tirion.ts` | Historical contract tests reported in `artifacts/nops006a/REPORT.md` | **LIVE PASS — historical**: `artifacts/nops006a/2026-12-22T16-15-03-153Z/` has real CLI aggregate, Omega result/trace, diff, and verification | The recorded repair used `google` / `gemini-3.5-flash-lite`; the separate Omega smoke used `gemini-3.1-flash-lite`. Do not imply identical model routes. |
| New-runtime constrained repair and independent verification | UNVERIFIED | UNVERIFIED | UNVERIFIED | Require actual Tirion terminal success, nonempty authorized diff, failing-before/passing-after host checks, unchanged tests, and zero unauthorized changes for the new run. |
| Immutable tests and disposable-worktree boundary | IMPLEMENTED in historical workspace/adapter/harness path | Historical contract coverage reported, current-run result UNVERIFIED | **LIVE PASS — historical scope only**: original/baseline/final regression hashes match and original repair changed only authorized fixture source | Verify the same boundary on the new cart run; normal trust review is mandatory. Permission/auth failure is BLOCKED, never an approval bypass. |
| Current checkout typecheck and unit/contract suite | IMPLEMENTED commands: `npm run typecheck`, `npm test` | UNVERIFIED for final submission revision; historical report records 43 tests / 14 files | Not a live-provider criterion | Attach current exit codes/logs and revision. Test doubles must remain labeled offline. |
| Persistent exact Omega checkpoints and safe recovery | UNVERIFIED; planned `checkpoint.json` | UNVERIFIED | UNVERIFIED | Inspect real saved checkpoint contents and prove stop/restart behavior without duplicate repair side effects. Merely writing a status JSON is insufficient. |
| Timestamped ongoing monitoring and final disposition | UNVERIFIED; planned `activity.jsonl`, `result.json`, `candidate.diff` | UNVERIFIED | UNVERIFIED | Check chronological activity, truthful disposition and termination, failure evidence, and actual artifact paths. |
| Unattended shift / six-hour duration | UNVERIFIED | UNVERIFIED | UNVERIFIED — **no six-hour run claimed** | Requested 22,500,000 ms is 6 h 15 min, not elapsed evidence. Need actual start/end times, activity continuity, interruptions, and final result. No official launch is asserted. |
| Qualification script | Package mapping IMPLEMENTED: `npm run qualify` → `scripts/qualify-repository.ts`; script behavior UNVERIFIED | UNVERIFIED | UNVERIFIED | Final flags and pass predicates PENDING. A package mapping is not an executed qualification. |
| CI on the submission revision | UNVERIFIED | Local checks are not remote CI evidence | UNVERIFIED | Record actual remote run URL/ID, revision, job outcomes, and logs. Availability of a CI command is not a passed run. |
| SonarQube quality gate | Workflow configuration exists in `.github/workflows/sonar.yml` | Not established by local tests | UNVERIFIED — **no passed gate claimed** | Requires configured service/authentication and the actual gate result for the submission revision. A configured wait flag is not a pass. |
| Spring Boot / Prometheus performance investigation | DEFERRED; existing source and `artifacts/nops006b/` retained | Not credited toward current monitor qualification | DEFERRED; no performance incident/repair pass asserted | Requires genuine deployment revision, telemetry, reproduction, measured comparison, and verification before any future performance claim. Existing performance audit placeholders are not independent evidence. |
| Public license and safe configuration template | IMPLEMENTED: full MIT `LICENSE`; placeholder-only `.env.example` | Documentation checks only | Not a live-provider criterion | `package.json` license metadata must match MIT before submission; never commit secrets. |

## Command contract and prerequisites

Inspected existing commands, not promises of successful execution:

```bash
npm ci
npm run typecheck
npm test
npm run smoke
npm run test:live
npm run repair:demo -- --prepare-only
```

`npm run repair` additionally requires an explicitly authorized disposable
`REPAIR_WORKSPACE`, a task argument, and `VERIFY_COMMAND_JSON` containing the real
host-owned argv from the generated execution plan. See the preserved README's
NOPS-006A instructions; no alternate adapter API is invented here.

**New package mappings exist, but script execution is UNVERIFIED:**

```bash
npm run repo:prepare
npm run shift -- --plan PATH --duration-ms 22500000 --interval-ms 60000
npm run qualify
```

`repo:prepare` maps to `scripts/repository-shift.ts --prepare-only`; `shift` maps to
that script without the prepare flag; `qualify` maps to `scripts/qualify-repository.ts`.
The scripts run through Node with `--env-file-if-exists=.env --import tsx`.
Replace `PATH` only with the actual generated plan after the implementation contract
is confirmed. Qualification-script options, successful pass predicates, and generated
evidence directory locations are **PENDING**. The bare qualification alias is not a
claim that no arguments are required. Do not infer new paths from historical runs.

Live prerequisites are local Gemini authentication, a compatible installed Tirion
CLI/profile, network access, and normal source-only workspace trust approval. The
`.env.example` key is a placeholder, not a working credential. Neither documentation
nor qualification requires inspecting a private credential store. Redact retained
logs and review them before publication.

## Evidence acceptance and update checklist

1. Record the exact source revision, command/argv, times, exit classification, and
   evidence directory for each check. Associate remote CI with that same revision.
2. Validate both runtime agents' real outputs, not only a wrapper's success string.
   Record actual usage only when reported; missing usage is unknown, never invented.
3. Require Tirion's structured completed result and actual model activity, then a
   source diff limited to the authorized worktree and an unchanged-test inventory.
4. Require independent host regression evidence before and after repair. Setup errors
   do not establish the intended initial regression. A model's claim is not a verifier.
5. Inspect all planned new artifacts, including exact checkpoints and timestamped
   activity. Prove resume separately from file creation and shift duration separately
   from the requested timer.
6. Retain failures and blocked outcomes. Never replace absent evidence with fabricated
   metrics, synthetic provider responses, or a successful historical run's identity.
7. For historical NOPS-006A, read `REPORT.md` and the underlying logs together. The
   preserved computed summary uses `repairPassed`; the harness's own predicate is
   `passed`. Interpret the actual schema rather than grepping an unrelated true value.
8. Preserve the NOPS-006A artifacts unchanged. Add new evidence under its own run
   identity. Update these rows and the demo mode only after results are reviewed.

See [the three-minute script](hackathon-demo-script.md) for a truthful recorded-evidence
fallback if any new live prerequisite remains blocked or unverified.
