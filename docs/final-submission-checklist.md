# NightOps — final hackathon submission checklist

**Do not submit this checklist as proof that unchecked requirements passed.**
Deadline: **December 23, 2026, 23:59 IST**.
Official rules: https://www.wemakedevs.org/hackathons/nightshift/rules

## Verified deliverables

- [x] Open-source MIT license and matching package/lockfile metadata.
- [x] Final typecheck passed; full offline suite passed **183 tests across 25 files**.
- [x] Completed live-evidence review found no unauthorized changes; protected test
  hash is unchanged and the current source diff matches the recorded candidate.
- [x] Initial publication scan: **54 files**, no detected credential matches;
  completed archive contents are verified against the scanned originals.
- [x] README: problem, solution, architecture, Omega/Tirion roles, prerequisites,
  setup/execution commands, seeded-sample disclosure, evidence, limitations and deferred scope.
- [x] Genuine Omega Detective invocation and actual Tirion Mechanic repair.
- [x] Real failing-before/passing-after regression in an isolated linked worktree.
- [x] Independent host verification, authorized source diff and unchanged tests.
- [x] Real SIGKILL after a persisted Omega checkpoint; restart did not repeat monitor;
  resumed investigation, repair, verification and evidence stages passed.
- [x] Submission description: `docs/submission-description.md`.
- [x] Three-minute presentation script: `docs/hackathon-demo-script.md`.
- [x] Separate on-camera recovery commands: `docs/unattended-qualification.md`.

The successful cart proof is `artifacts/qualification/live-preflight/crash-resume-fixed/`.
The preceding failed citation-contract run is retained as failure evidence, not a pass.
The original NOPS-006A execution evidence remains untouched.

## Mandatory operational requirements — still open

- [ ] **Six-hour elapsed execution:** PID **64355** started its authoritative shift at
  `2026-12-22T21:38:33.448Z` (December 23, **03:08:33 IST**), with deadline
  `2026-12-23T03:39:33.448Z` (**09:09:33 IST**). The latest inspected evidence showed
  it still running, six real passing checks and no final morning report. No restart
  was performed. A scheduled deadline is not elapsed-run proof.
- [ ] After completion, review `artifacts/qualification/six-hour/morning-report.md`,
  `morning-report.json`, `shift-state.json` and **every** record in `checks.jsonl`.
  Require at least 21,600,000 ms actual elapsed time, chronological actual subprocess
  checks and truthful incident/failure disposition. Investigate gaps rather than
  inventing checks or altering timestamps. Preserve stdout/stderr and the startup record.
- [ ] Scan and publish the **completed** six-hour evidence separately. Mutable logs,
  lock files and unfinished state are not part of the current completed-evidence package.
- [ ] **SonarQube quality gate on final main revision:** UNVERIFIED. Project key
  `sharad-aghara-NightOps`. No SonarQube MCP tools are connected; add SonarQube under
  `/config mcp-servers`, then inspect the actual main-branch gate and record revision,
  analysis identity, status and any failing conditions. Do not weaken the gate.
- [ ] Verify actual GitHub Actions outcomes for that same final revision. The local
  tests and configured `sonar.qualitygate.wait=true` are not a remote gate pass.
- [ ] Verify public repository visibility and event-time project eligibility.
- [ ] Record/upload the final video (maximum three minutes), showing Tirion use,
  actual runtime agents and genuine pull-the-plug evidence. Clearly label recorded
  evidence; do not call the seeded regression a production outage.
- [ ] Submit the required feedback form and final event entry; retain their confirmations.

## Evidence publication

The completed live-preflight records are packaged losslessly in
`artifacts/qualification/live-preflight-evidence.tar.gz` to avoid committing redundant
large JSON snapshots individually. `artifacts/qualification/publication-review.json`
records independent verification, secret-scan scope and per-file hashes. Raw originals
remain locally available. Extract for inspection under a separate project directory:

```bash
mkdir -p artifacts/qualification/review
tar -xzf artifacts/qualification/live-preflight-evidence.tar.gz -C artifacts/qualification/review
cat artifacts/qualification/review/live-preflight/crash-resume-fixed/qualification.json
cat artifacts/qualification/review/live-preflight/crash-resume-fixed/incident/candidate.diff
```

The immutable six-hour startup record is included, but not its unfinished report.
The publication commit and push outcome are given in the execution handover response;
a pending commit or successful remote read must never be described as a successful push.

## Read-only morning verification

Run from the NightOps root, without stopping or restarting the shift:

```bash
ps -p 64355 -o pid,ppid,sid,stat,etime,args
cat artifacts/qualification/six-hour/shift-state.json
cat artifacts/qualification/six-hour/morning-report.md
cat artifacts/qualification/six-hour/morning-report.json
```

If the report is absent, inspect the process and stderr before considering recovery.
A restart cannot retroactively establish six uninterrupted hours.
