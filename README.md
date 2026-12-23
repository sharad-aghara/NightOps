# NightOps

> **Latest execution status:** genuine live cart repair and SIGKILL/resume
> qualification passed. The regression-monitor shift completed December 23,
> **03:08:33–09:09:33 IST**: **361 passing checks over 6 hours 1 minute**,
> with zero failures or skipped slots. Live AI repair was verified separately before
> this monitoring window; no new model work during the six-hour window is claimed.
> See [the final checklist](docs/final-submission-checklist.md) and
> [execution handover](docs/unattended-qualification.md). SonarQube gate verification
> and final submission remain open; earlier unverified labels describe recovery history.

**An autonomous repository regression monitor with evidence-backed repair.**
NightOps' hackathon scope is to monitor a repository's regression checks, investigate
failures, and repair only authorized source in a disposable Git worktree. The runtime
architecture uses an **Omega Detective agent** for investigation, followed by a
**Tirion Mechanic** for constrained source edits and independent host verification.
Omega orchestrates monitor → detective → mechanic → verify → evidence with persisted
checkpoints. These runtime roles are distinct from the Tirion coding agent used to
develop NightOps. There is no second Gemini audit agent in the repository graph.
Offline contracts and real failing-baseline preparation are verified; a complete
live cart shift and crash-resume qualification remain unverified. The historical
live Omega/Tirion proof below is genuine and preserved.

The defective demo is a **deliberately seeded sample regression**, not a production
outage or an incident observed in somebody else's repository. Spring Boot / Prometheus
performance investigation remains **DEFERRED**, not discarded: its implementation,
NOPS-006B artifacts, and all NOPS-006A documentation/evidence are retained.

## Submission guide and current evidence

- [Three-minute demo script](docs/hackathon-demo-script.md): timecoded presentation,
  prerequisites, and an explicit recorded-evidence fallback.
- [Qualification matrix](docs/hackathon-qualification.md): implemented, offline, live,
  blocked, and unverified claims with evidence boundaries.
- [NOPS-006A execution report](artifacts/nops006a/REPORT.md): historical real Omega
  model invocation and a verified Tirion sample repair, including original failures.

The executable repository entry points are verified with `--help`, and preparation
has produced a real failing cart regression in an isolated linked worktree. See
[recovery qualification](docs/recovery-qualification.md) for exact commands and
current evidence boundaries. No six-hour autonomous run, live cart repair,
remote CI success, or passed SonarQube quality gate is claimed.

## Problem and solution

Regression checks can fail while maintainers are offline. A repair that changes the
test or merely claims success is not useful. NightOps schedules real test processes,
uses Omega to coordinate investigation and repair, delegates source-only edits to
the actual Tirion CLI, and hands over a diff plus independently checked evidence.
Candidates remain in disposable worktrees; nothing is automatically merged.

## Repository shift quickstart

Use Node.js **22.18 or later** (including `node:sqlite`), npm, Git, and an installed
Tirion CLI for live repair. No Docker services are needed for this MVP.

```bash
npm ci
npm run typecheck
npm test
npm run repo:prepare -- --evidence-dir artifacts/demo/preparation
# Review source-only permissions in the workspace printed above using normal Tirion /trust.
npm run shift -- --plan artifacts/demo/preparation/plan.json --duration-ms 60000 --interval-ms 10000 --evidence-dir artifacts/demo/shift
```

Preparation makes no model calls and requires the seeded cart assertion to fail.
The shift invokes real model services when it sees a failure; configure local
Gemini/Tirion credentials first. Use `--duration-ms 22500000 --interval-ms 60000`
for a requested 6h15m shift, not proof that six hours elapsed. Reusing an evidence
directory preserves its original deadline; interrupted repairs are not blindly
replayed. A check begun before the deadline gets its full timeout budget.

Outputs include `checks.jsonl`, `shift-state.json`, `morning-report.json`, and
human-readable `morning-report.md`. Incident subdirectories hold Omega checkpoints,
activity, verification, and `candidate.diff`. The exact crash qualification command
is `npm run qualify -- --plan artifacts/demo/preparation/plan.json --evidence-dir artifacts/demo/qualification`;
it kills its own child after a persisted monitor step and resumes real execution.
It is a live experiment, not an offline check, and has not been rerun in recovery.

## Known limitations and deferred work

The new cart graph has offline coverage, not a newly verified live repair. Its
Detective route is Google `gemini-3.1-flash-lite`; Mechanic requests Google
`gemini-3.5-flash-lite`. Historical successful execution is narrower evidence.
Host verification, not an additional model auditor, is the acceptance authority.
Worktree trust can require normal operator review before unattended execution.
Prometheus improvements, performance regression detection, production container
replacement, advanced SonarQube integration, dashboards and refactoring are deferred.
Existing NOPS-006B source is retained, not launched or advertised as qualified.
Tirion was the development tool for recovery; runtime test doubles are offline only.

## Submission materials

- [Concise submission description](docs/submission-description.md)
- [Three-minute demo script](docs/hackathon-demo-script.md)
- [Current qualification and official-rule blockers](docs/recovery-qualification.md)

## Setup and prerequisites

- A Node.js release supporting the checked-in scripts' `--env-file-if-exists` and
  `--import tsx` options, npm, and Git. Install the pinned dependency graph with
  `npm ci`; the existing `npm install` setup is also supported.
- For a live run: network access, a valid locally configured Gemini route, and an
  installed Tirion CLI/profile compatible with the adapter. NOPS-006A's recorded
  CLI was `0.5.0.983+a793bae22837`, with Omega `1.9.0`; that is historical evidence,
  not a guarantee that another CLI version has the same contract.
- A disposable worktree with explicit source-only authorization and normal Tirion
  `/trust` approval before repair. Never weaken permission or sandbox policy to make
  a demo pass; a trust, authentication, or provider failure is a blocker.
- Keep credentials local. `.env.example` contains placeholders only. Set a real
  `GEMINI_API_KEY` in your local environment or ignored `.env`, never in the example,
  a recording, or committed logs. Configure Tirion authentication through Tirion;
  neither this setup nor the demo requires reading its private credential store.

```bash
npm ci
cp .env.example .env
# Edit .env locally to set GEMINI_API_KEY; do not print it in demo output.
```

The repository license is [MIT](LICENSE), copyright NightOps contributors. Package
metadata must agree with that license before submission; it is not evidence of a
successful CI or quality-gate run.

## Offline checks

```bash
npm run typecheck
npm test
npm run smoke
```

`npm test` includes offline unit/contract tests only, never `src/live-smoke.test.ts`
or disposable worktree copies. Mock subprocess results in contract tests are not
live-provider evidence. Existing monitoring tests may warn about unavailable localhost services.

## NOPS-006A: genuine Omega / Tirion execution

Inspected implementation contracts: installed `@future-agi/omega-core` **1.9.0**
README examples, `dist/{framework,workflow,runtime,models,types,tools}.d.ts`,
and runtime workflow implementation; installed Tirion `--help`, `help headless`,
and version-matched bundled headless, credential-binding and retry documentation.
No subagent API or synthetic success adapter is used.

### 1. Configure the live route locally

Set `MODEL_PROVIDER` and `MODEL_ID` in your shell or root `.env`, with the matching
provider key. For the existing example route these are `google`,
`gemini-3.1-flash-lite`, and `GEMINI_API_KEY`. Never commit credentials or paste
keys into logs. The live smoke accepts `google`, `openai`, `anthropic`, `groq`, or
`openrouter`; there is no echo/default-model fallback.

Optional repair overrides: `TIRION_PROVIDER` (an installed Provider profile),
`TIRION_MODEL`, `TIRION_TIMEOUT_MS` (default 180000), and
`TIRION_CREDENTIAL_ENV` (the environment variable *name*, not a secret).
`LIVE_TIMEOUT_MS` defaults to 60000. The commands below load the root `.env` if present.

### 2. Invoke an actual Omega model node

```bash
npm run test:live
```

This separate suite registers `createProviderFromModel(...)` in Omega's
`ProviderRegistry` and runs an `agent` workflow node. It requires a succeeded model
step, runtime run/trace IDs, one observed model response, and the exact requested
answer. Usage is captured from the actual provider response via runtime middleware;
unreported usage is `null`, not invented. Waiting, refusal, cancellation, truncation,
and failure cannot pass. Provider and runtime retries are disabled; one model call is allowed.

Evidence: `artifacts/nops006a/live/omega-live.json`, or the directory selected by
`NIGHTOPS_EVIDENCE_DIR`.

### 3. Demonstrate repair in a real disposable Git worktree

For an attended run, first prepare without any model calls:

```bash
npm run repair:demo -- --prepare-only
```

In the worktree printed by that command, review and approve the generated source-only
rules through Tirion's normal `/trust` flow. Then run the exported workflow using the
command below and its generated verification array. The complete `npm run repair:demo`
harness performs all phases, but a fresh untrusted worktree must fail closed rather
than silently approve its own permissions.

The harness:

1. Creates a detached linked worktree under `.nightops-runs/` and commits a genuinely
   defective fixture as its baseline (never commits the primary checkout).
2. Runs the original, byte-identical `src/fixtures/defective.test.js` and requires
   its assertion failure (`expected -1 to be 3`), not a setup failure.
3. Calls the exported `runRepairWorkflow` / `createRepairWorkflow` in
   `src/workflows/repair.ts`. Omega executes the registered Tirion tool node, then a
   separate host-owned verification tool node. There are no approval-only nodes.
4. Tirion receives a diagnostic task, not the defect's patch. The installed CLI uses
   `--prompt`, `--format result-json`, `--build-provider-profile`,
   `--build-base-model`, `--cd`, and `--timeout`. Only read/search/edit tools are exposed;
   no model shell, delegation, or arbitrary tool dispatcher is exposed.
5. Independently runs the regression again in a new host process after the workflow,
   checks the original test hash, checks all inventoried workspace files for unauthorized
   changes, and requires a nonempty Git source diff against the defective baseline.

The adapter refuses the primary checkout, unmarked directories, source symlinks,
authorizations covering tests, or altered disposable-worktree permissions. The
worktree's permission allowlist grants only read/search and the exact authorized
source edit; `manual` + `fail-on-ask` refuses other writes. It requests required shell
sandboxing and does not fall back to unsandboxed execution. Integrity snapshots are an
additional detection check, not a substitute for permissions. Tirion's runtime/session
metadata remains in its normal store; source modifications are confined to the
explicitly authorized disposable worktree. Existing higher-tier machine policy may
refuse the launch; it must not be relaxed to force a passing demonstration.

When an environment authentication binding is explicitly requested, the generated
provider profile disables request and stream reconnect retries. With an existing
local profile, no Shared provider override is written: this CLI replaces complete
profiles rather than merging retry fields, so the installed finite retry defaults
remain (five additional request attempts, five no-progress reconnects, with a separate
finite reconnect ceiling). Omega tool-node retries are not enabled, Tirion allows at
most eight model steps, and both the CLI and parent enforce timeouts. Never retry a
failed repair blindly: inspect its recorded changes first.

New worktree permission rules require the user's normal `/trust` review and approval
before `manual` + `fail-on-ask` can edit the authorized source. Prepare first, review
the generated rules, and check effective configuration with `tirion config validate
--strict` and `tirion permissions check`. A trust/setup failure is a blocker, not a
reason to disable policy or treat the run as successful.

Run `npm run repair:demo -- --prepare-only` to create and prove just the failing baseline
without any LLM calls. This does **not** demonstrate a completed repair.

### Re-run the exported workflow against an authorized prepared worktree

```bash
REPAIR_WORKSPACE=/absolute/path/to/disposable/worktree \
VERIFY_COMMAND_JSON='["executable","regression-argument"]' \
NIGHTOPS_EVIDENCE_DIR=artifacts/nops006a/manual \
npm run repair -- "Inspect the failing fixture regression and repair the authorized source. Preserve all tests."
```

Use the real `verificationCommand` array from the generated `execution-plan.json`,
not the placeholder command above. Authorization and restrictive `tirion-settings.toml`
are generated by the demonstration harness. `TIRION_CREDENTIAL_ENV` selects an
environment source for that disposable profile. When omitted, the existing local
Tirion profile's authentication is preserved; the harness never reads its private
credential store. Configure other credential sources through Tirion itself before execution.

### Evidence and success criteria

Timestamped directories under `artifacts/nops006a/` contain `before.json`, the
execution plan and baseline SHA, `omega-repair.json`, `omega-trace.json`,
`tirion-result.json` (including the actual CLI aggregate, session ID, requested and
reported provider/model, exit classification and available tool counts), `after.json`,
`repair.diff`, Git status, and `summary.json`. Records are redacted for known secrets.
A failed run preserves failure evidence and returns nonzero; it is never promoted to
success. The worktree is retained for inspection and is excluded from normal tests.
Provider refusal/setup failure is not a live invocation, a passing offline mock is not
live evidence, and only `summary.json` with `passed: true` plus the underlying logs
supports a successful repair claim.
