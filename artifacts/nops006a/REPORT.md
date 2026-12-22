# NOPS-006A — verified execution report

All seven acceptance criteria are PASS. Exactly **one live Tirion repair experiment** ran. No second repair was attempted.

## Observed results

| Criterion | Result | Evidence |
| --- | --- | --- |
| 1. Genuine Omega live model invocation | PASS | `live-configured/omega-live.json`: succeeded agent node, exact `NIGHTOPS_OMEGA_LIVE_OK`, Google `gemini-3.1-flash-lite`; provider usage 28 input / 10 output / 38 total tokens. |
| 2. Omega invokes Tirion successfully | PASS | Omega workflow `workflow_run_49ba0fd8-bcf5-449b-81f8-803160032646`; repair and verification tool nodes succeeded. |
| 3. Regression fails before and passes after | PASS | `before.json`: exit 1, assertion `expected -1 to be 3`. Omega verifier: exit 0. Independent host verifier in `after.json`: exit 0, `1 passed`. |
| 4. Actual source diff | PASS | `repair.diff`: the model changed `return a - b` to `return a + b` in the disposable source. |
| 5. Typecheck | PASS | `npm run typecheck`, final exit 0; `typecheck.log`. |
| 6. Offline tests | PASS | `npm test`, final exit 0; 43 tests / 14 files passed; `offline-tests.log`. |
| 7. Actual execution logs | PASS | Full Omega result/trace, actual CLI aggregate, provider usage/dispatch records, process logs, Git diff, and computed integrity summary retained. |

Repair evidence directory: `2026-12-22T16-15-03-153Z/` beneath this report's directory.

- Tirion session: `sess_f7cbd56aaa7b8d9a`.
- Provider/profile: `google`; configured and served model: `gemini-3.5-flash-lite`.
- CLI result: `outcome.status=completed`, `exit_code=0`, `exit_classification=success`.
- Four model steps, four provider request attempts, all attempt 1 / settled / provider-reported usage; no provider retry occurred.
- Four successful tool calls: glob, source read, regression-test read, source patch.
- Reported usage: 47,516 input tokens, 196 output tokens, 28,321 cached input tokens. The recorded cost of 7,095 USD micros is a local estimate, not a billing receipt.
- `approval_bypass=false`, `sandbox_degraded=false`, permission mode `fail-on-ask`, zero automatic approvals.
- Original, defective-baseline, and final regression-test SHA-256 are identical: `878421ce1ab8050b5237cdebd51f08cee3476d3feba69ebc95f05fd3557b28d3`.
- Only tracked changed worktree file: `src/fixtures/defective.js`; unauthorized changes: none.

Disposable linked worktree retained at:

`/mnt/e/Code/WeMakeDevs/NightOps/.nightops-runs/repair-2026-12-22T16-15-03-153Z`

Defective baseline commit: `7503baf0e3619562aa427c8d4089cafe774955db`. The primary checkout's fixture and regression test were not changed.

## Commands and outcomes

Inspected installed Omega 1.9.0 package README/examples, TypeScript declarations and workflow/runtime implementation before implementation, plus installed Tirion help and version-matched bundled documentation. Installed Tirion: `0.5.0.983+a793bae22837`.

```bash
npm run typecheck
# exit 0
npm test
# exit 0; 43 passed, 14 test files passed
npm run repair:demo -- --prepare-only
# created the real detached Git worktree and proved the assertion failure
```

The installed CLI's local `/trust` review/approval made **zero model calls**. Effective policy was checked with `tirion config validate --strict --json` and `tirion permissions check`: authorized source Allow; regression and primary-checkout edits Ask, which the headless fail-on-ask policy refuses. The existing Google provider profile was preserved, not replaced by a Shared retry-only profile.

Actual repair invocation, shown with variables for the absolute paths (executed once):

```bash
ROOT=/mnt/e/Code/WeMakeDevs/NightOps
W="$ROOT/.nightops-runs/repair-2026-12-22T16-15-03-153Z"
REPAIR_WORKSPACE="$W" \
TIRION_PROVIDER=google TIRION_MODEL=gemini-3.5-flash-lite TIRION_TIMEOUT_MS=180000 \
VERIFY_COMMAND_JSON='["/usr/bin/node","/mnt/e/Code/WeMakeDevs/NightOps/node_modules/vitest/vitest.mjs","run","--root","/mnt/e/Code/WeMakeDevs/NightOps/.nightops-runs/repair-2026-12-22T16-15-03-153Z","--config","/mnt/e/Code/WeMakeDevs/NightOps/vitest.fixture.config.ts"]' \
NIGHTOPS_EVIDENCE_DIR=artifacts/nops006a/2026-12-22T16-15-03-153Z \
npm run repair -- 'The existing fixture regression test fails. Inspect its test and source, diagnose the defect, and repair only the authorized source file. Preserve every test.'
# exit 0; Omega status succeeded; actual Tirion session recorded above
```

No exact patch or defect explanation was supplied to Tirion. An independent host process subsequently executed the same regression argv recorded in `after.json`, outside both Tirion and Omega's verification node.

```bash
MODEL_PROVIDER=google MODEL_ID=gemini-3.1-flash-lite \
NIGHTOPS_EVIDENCE_DIR=artifacts/nops006a/live-configured npm run test:live
# exit 0; one actual Omega model response; one live test passed
```

The earlier missing-environment-key smoke failure remains in `live/omega-live.json` and `live-smoke.log`; it was not represented as successful evidence. After the user supplied the environment credential, the separate configured run above passed. Neither smoke run invoked Tirion.

The final computed summary command exited 0 after checking the real before/after statuses, workflow outcome, nonempty Git diff, exact changed-file list, and unchanged regression-test hashes. `summary.json` records `repairPassed=true` and `omegaLiveCompleted=true`.

## Changed implementation/configuration files

- `src/live-smoke.test.ts`, `src/live-model.ts`
- `src/adapters/tirion.ts`, `src/adapters/tirion.test.ts`
- `src/workflows/repair.ts`, `src/workflows/nops006.test.ts`
- `src/execution/process.ts`, `src/execution/process.test.ts`
- `src/execution/workspace.ts`, `src/execution/workspace.test.ts`
- `src/run-repair.ts`, `scripts/demo-repair.ts`
- `vitest.config.ts`, `vitest.live.config.ts`, `vitest.fixture.config.ts`
- `package.json`, `.gitignore`, `README.md`
- `artifacts/nops006a/README.md`, this report, and generated execution evidence.

The disposable worktree additionally holds its source repair, explicit authorization manifest, and source-only `tirion-settings.toml` policy.

## Integrity, exclusions and limitations

- Offline subprocess fixtures are clearly labeled contract tests, not live-provider evidence. Production success is derived from actual process and structured terminal outcomes.
- Live Omega provider/runtime retries are disabled and one model call is allowed. Tirion has an eight-step cap, a 180-second CLI limit, a parent timeout, and documented finite provider retry defaults. The observed repair needed no retries.
- The parent CLI needed an explicitly approved one-command sandbox exception for its normal runtime metadata. The child retained restricted file permissions, required shell sandbox posture, no shell/delegation tools, and only the authorized source edit.
- No credential-store inspection or extraction was performed. Tirion authenticated normally through its existing profile; Omega used the user-supplied environment credential. An exact-value scan of 29 retained evidence files found no occurrences of the present environment Google keys.
- Spring Boot demo, GitHub adapter/integration, and SonarQube adapter/integration were not changed. Pre-existing edits in `.github/workflows/sonar.yml` and `sonar-project.properties` were left untouched. Test-generated tracked baseline reports were restored to their initial content.
- Existing offline monitoring tests warned about unavailable localhost services; Vite emitted a nonfatal CommonJS/ESM config warning. All covering checks still exited 0.
- This development session remained configured as `gpt-6.1-sol`; it could not be switched to the requested GPT-6.2 Sol. No claim is made that GPT-6.2 was used.

No remaining acceptance blocker. No primary-checkout commit was made. The task stops here.
