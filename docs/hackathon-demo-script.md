# NightOps: three-minute hackathon demo

## Recovery demo: exact three-minute recorded-evidence mode

Use this mode for the recovered MVP; the older planning notes below are retained
for context, not current execution claims.

- **0:00–0:25:** Explain the problem: overnight regressions need a checked repair,
  not a model's promise. Show the README architecture and source-only boundary.
- **0:25–0:50:** Run `npm run repo:prepare -- --evidence-dir artifacts/video/preparation`.
  Show the generated `before.json` assertion failure. Label it a seeded sample.
- **0:50–1:20:** Show preserved `artifacts/nops006a/live-configured/omega-live.json`
  and the real Omega repair trace. Explain Detective → Mechanic → host verification;
  do not claim the historical trace proves the new cart graph.
- **1:20–1:55:** Show historical `tirion-result.json`, `repair.diff`, `before.json`,
  `after.json`, and `summary.json` under `artifacts/nops006a/2026-12-22T16-15-03-153Z/`.
  Point to actual session identity, successful host verification and unchanged tests.
- **1:55–2:25:** Show current offline test results and the shift command in README.
  Explain persisted Omega checkpoints, no blind replay, and Markdown morning reports.
  State that a new live crash/resume and six-hour shift have not been demonstrated.
- **2:25–3:00:** Show `docs/recovery-qualification.md`: real successes, limitations,
  mandatory event evidence still missing, and deferred features. Show Tirion as the
  development tool. Do not submit this as a passing pull-the-plug demonstration.

A live recording must additionally show actual agent work and the real stop/restart
qualification; a recorded historical walkthrough does not satisfy that event rule.
Do not launch another paid repair just to fill the recording.

## Evidence posture

This is a presentation runbook, not a record of a successful new run. The submission
scope is an autonomous **repository regression monitor** with two Gemini runtime
agents through Omega and a constrained, independently verified Tirion repair.
New monitor, two-agent, shift, checkpoint-resume, and CI evidence is **UNVERIFIED**
pending actual results. Do not describe a planned command as executed.

The new demonstration uses a **deliberately defective cart sample**. It is not an
external production incident, and it is not a second presentation of the earlier
arithmetic sample as a new experiment. Historical NOPS-006A evidence remains valid
for its original, narrower Omega/Tirion integration claim.

## Before recording (outside the three minutes)

1. Install dependencies with `npm ci`. Copy `.env.example` to ignored `.env` and
   configure Gemini locally. Do not display keys, `.env`, or credential stores.
2. Run `npm run typecheck` and `npm test`. Record actual exit codes and logs; do not
   reuse a historical test count as the current checkout's result.
3. Confirm the final monitor CLI and qualification flags from the implementation.
   The package mappings below exist; their end-to-end behavior is **UNVERIFIED**:

   ```bash
   npm run repo:prepare
   npm run shift -- --plan PATH --duration-ms 22500000 --interval-ms 60000
   npm run qualify
   ```

   `PATH` is an explicit placeholder for an actual generated plan. The requested
   duration is 6 hours 15 minutes; a configured duration is not elapsed-run evidence.
   `npm run qualify` maps to `scripts/qualify-repository.ts`; any required options
   are **PENDING**. Do not assume the bare invocation qualifies a run or invent flags.
4. Prepare an authorized disposable worktree and review its source-only permissions
   through the normal Tirion trust flow. Confirm tests and the primary checkout are
   outside the edit allowlist. A permission/authentication failure blocks the live demo.
5. Select either **A: live new-runtime demonstration**, only after its evidence is
   verified, or **B: recorded historical integration walkthrough**. Label B clearly;
   it is not evidence that the new two-agent monitor or overnight shift passed.
6. Keep the actual evidence directory open. Planned new-runtime artifact names are
   `checkpoint.json`, `activity.jsonl`, `result.json`, and `candidate.diff`; existence,
   contents, paths, and successful outcomes still require verification.

## Timecoded presentation (exactly 3:00)

| Time | On screen / action | Suggested narration and evidence boundary |
| --- | --- | --- |
| **0:00–0:20** | README scope and qualification matrix. | “NightOps monitors repository regressions, investigates a failure, and attempts a bounded source repair with independent verification. This is a seeded sample, not a production outage.” State whether this is live mode A or recorded mode B. |
| **0:20–0:45** | A: actual cart regression failure and disposable worktree authorization. B: NOPS-006A `before.json` and recorded execution plan. | “First the host proves a real assertion failure. The model cannot edit tests or the primary checkout.” In B, explicitly name the historical arithmetic sample; do not call it the new cart sample. |
| **0:45–1:15** | A: actual Omega investigation/audit runtime records, provider/model identities and trace IDs. B: `artifacts/nops006a/live-configured/omega-live.json`. | A only: explain the two Gemini runtime roles using their real evidence. B: “This separate historical smoke proves one live Gemini agent node through Omega, not the new two-agent runtime.” Do not relabel tool nodes as model agents. |
| **1:15–1:45** | A: real Tirion aggregate and `candidate.diff`. B: NOPS-006A `tirion-result.json` and `repair.diff`. | “Omega invokes the actual Tirion CLI. Success requires a completed structured result, a real authorized source diff, and independent checks—not the model saying it fixed something.” Never provide the repair's exact patch to the model. |
| **1:45–2:10** | Actual host verification exit, original test integrity, changed-file inventory, and final disposition. | Show fail-before / pass-after evidence and unchanged tests. If verification failed or evidence is absent, say “blocked” or “unverified”; do not show a success badge. |
| **2:10–2:35** | A: inspect actual `checkpoint.json` and timestamped `activity.jsonl`; show resume only if proven. B: show the UNVERIFIED durability/shift rows. | “Persistence and elapsed unattended operation need their own evidence. A checkpoint file alone does not prove crash recovery, and a requested six-hour duration is not a completed six-hour run.” |
| **2:35–3:00** | Qualification matrix, any actual CI result, and deferred-work note. | “Here is what is implemented, tested offline, live-verified, or blocked. Spring Boot/Prometheus performance work is deferred and retained. We do not claim a passed SonarQube gate or six-hour run without the underlying results.” End at 3:00. |

## Known historical commands (not the new runtime)

These commands exist in the inspected `package.json`:

```bash
npm run typecheck
npm test
npm run smoke
npm run test:live
npm run repair:demo -- --prepare-only
```

The live smoke calls a provider and the prepare-only command creates a disposable
Git worktree and proves a failing sample baseline; neither is an overnight monitor.
Do not start a paid live call merely to fill time during recording.

For an already authorized prepared worktree, the existing repair CLI is:

```bash
REPAIR_WORKSPACE=/absolute/path/to/disposable/worktree \
VERIFY_COMMAND_JSON='["executable","regression-argument"]' \
NIGHTOPS_EVIDENCE_DIR=artifacts/nops006a/manual \
npm run repair -- "Inspect the failing fixture regression and repair the authorized source. Preserve all tests."
```

The paths and verification argv above are placeholders. Use the actual generated
`execution-plan.json` values, not the placeholder executable. This historical repair
entry point does not establish the new monitor's CLI or two-agent qualification.

## Recorded-evidence fallback

Use `artifacts/nops006a/REPORT.md` and its linked run directory, including
`before.json`, `after.json`, `omega-repair.json`, `omega-trace.json`,
`tirion-result.json`, `repair.diff`, and `summary.json`. Read the actual schema:
the preserved historical computed summary uses `repairPassed`, while the harness's
own summary predicate is `passed`. Neither predicate alone replaces the logs.

Keep failed provider/setup records visible as failures. Never silently switch from a
blocked live run to historical evidence while continuing to narrate it as live. If
new-runtime evidence has not arrived, complete mode B and leave its qualification
rows UNVERIFIED rather than manufacturing an end-to-end result.
