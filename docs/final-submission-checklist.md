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

- [x] **Six-hour elapsed execution:** original PID **64355** completed without restart,
  from `2026-12-22T21:38:33.448Z` (**03:08:33 IST**) to
  `2026-12-23T03:39:33.496Z` (**09:09:33 IST**): **21,660,048 ms** elapsed.
- [x] Reviewed both morning reports, final shift state and **all 361 records** in
  `checks.jsonl`: 361 passing actual Node regression checks, zero failures, zero
  skipped slots and zero incidents. Protected regression-test hash remains unchanged.
- [x] Final evidence was secret-scanned and packaged separately as
  `artifacts/qualification/six-hour-evidence.tar.gz`, with a checksum file and
  independent `six-hour-review.json`. Original timestamps and records are unaltered.
  The six-hour window is real monitoring of the already repaired sample; live model
  repair was demonstrated separately before it. Organizer acceptance is not inferred.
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

The completed six-hour reports and all check records are in the separate
`six-hour-evidence.tar.gz`; extract it with the same command pattern to inspect
the `six-hour/` directory. The archive contains the original startup record as well.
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
