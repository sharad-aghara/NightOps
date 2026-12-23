# Final MVP recovery qualification

> This report records the earlier recovery checkpoint. A subsequent genuine live
> repair/crash-resume qualification passed and a six-hour shift was launched;
> see [the current execution handover](unattended-qualification.md). The six-hour
> run must finish and its actual logs be reviewed before claiming duration qualification.

## Result

The repository MVP compiles and its offline suite passes: **179 tests in 24 files**.
This is a working demonstrable MVP with preserved live integration evidence, **not
an assertion of full hackathon eligibility**. No expensive live repair experiment
was repeated during recovery, and no existing container was modified or launched.

## Recovery performed

- Restored missing `src/repository/fixture.ts` and `storage.ts`, which prevented
  TypeScript compilation in the interrupted qualification work.
- Restored isolated linked-worktree cart preparation, source-only authorization,
  protected test hashes and host-owned Node test argv validation.
- Fixed a scheduled-check deadline bug: a check begun before handover receives its
  normal timeout, rather than a shortened budget that could generate false incidents.
- Added a human-readable `morning-report.md` alongside the existing JSON handover.
- Retained the verified NOPS-006A adapter/workflow and original artifacts unchanged.
  Existing NOPS-006B implementation is retained but remains deferred; its Docker,
  telemetry and performance paths were not exercised against running services.
- Corrected current README claims: the repository graph has an Omega Detective and
  a Tirion Mechanic, not two independent Gemini audit agents. Host checks verify repair.

## Checks actually executed

| Check | Result | Boundary |
| --- | --- | --- |
| `npm run typecheck` | PASS, exit 0 | Final recovery source |
| `npm test` | PASS, exit 0; 179 tests / 24 files | Offline contracts, local subprocess/Git/HTTP fixtures; not provider evidence |
| `npm run shift -- --help` | PASS, exit 0 | Executable shift CLI contract |
| `npm run qualify -- --help` | PASS, exit 0 | Executable live qualification CLI contract, not a qualification run |
| `npm run repo:prepare -- --evidence-dir artifacts/recovery/preparation` | PASS, exit 0 | Real isolated cart baseline; two tests, one intentional assertion failure; no model call |
| Historical repair evidence inspection | PASS | Before exit 1, after exit 0, nonempty diff, equal original/baseline/final test hashes, no unauthorized changes |
| Candidate credential scan | PASS | 86 candidate files plus 8 separately scanned preserved NOPS-006A logs; no exact local credential matches or common private-key/Google/GitHub token patterns; not a universal secret-detection guarantee |
| Package metadata validation | PASS | Root lockfile and package manifest agree on MIT and unchanged dependencies |
| Intended-change whitespace check | PASS | Existing unrelated CRLF-only edits in Sonar workflow/properties excluded and left untouched |

Preparation records: `artifacts/recovery/preparation/{plan,before}.json`. These paths
identify a retained local worktree; fresh clones should generate a new plan.
Historical records: `artifacts/nops006a/REPORT.md`,
`artifacts/nops006a/2026-12-22T16-15-03-153Z/` and
`artifacts/nops006a/live-configured/omega-live.json`.
The historical computed summary uses `repairPassed`, not `passed`.

Nonfatal warnings: experimental Node SQLite API, Vite CommonJS/ESM configuration,
and temporary Git fixture default-branch hints. No warning was suppressed by policy
changes. Legacy GitHub/Sonar test output is a test double, not remote success.

## Exact demonstration commands

Safe baseline-only demonstration (no model calls):

```bash
npm run repo:prepare -- --evidence-dir artifacts/demo/preparation
```

For live source repair, first configure local Gemini credentials and the installed
Tirion profile, review the printed worktree using normal Tirion `/trust`, then:

```bash
npm run shift -- --plan artifacts/demo/preparation/plan.json --duration-ms 60000 --interval-ms 10000 --evidence-dir artifacts/demo/shift
```

No auto-approval, credential-store extraction, or sandbox weakening is supported.
An authentication or trust error is a real failed/blocked run. Morning reports live
under the shift evidence directory. Candidate changes are not merged automatically.

Optional live crash qualification, not rerun during recovery:

```bash
npm run qualify -- --plan artifacts/demo/preparation/plan.json --evidence-dir artifacts/demo/qualification
```

It starts a real child, persists the monitor checkpoint, SIGKILLs that exact child,
restarts it and requires the monitor not to repeat, the later live stages to complete,
a passing independent regression and nonempty authorized diff. Use fresh evidence
and an unrepaired prepared sample. This cannot be counted as passed without results.

## Official event requirements and remaining blockers

Official-page discovery located these organizer pages:

- https://www.wemakedevs.org/hackathons/nightshift
- https://www.wemakedevs.org/hackathons/nightshift/rules

Direct retrieval of the official rules page succeeded with HTTP 200 after mandatory
web approval. It confirms a public licensed repository built with Tirion, Omega
agents, a passing unchanged main-branch SonarQube quality gate, at least six hours
of unattended operation with logs, a video of at most three minutes showing Tirion,
running agents and the pull-the-plug test, and a feedback form. Code, agents and the
SonarQube project must be created during the event (December 17–23, 2026).
Source: https://www.wemakedevs.org/hackathons/nightshift/rules

The following are not established by this recovery:

1. Six hours of actual uninterrupted unattended operation. The 22,500,000 ms default
   requests 6h15m; neither a timer setting nor compressed offline tests proves elapsed operation.
2. A live cart workflow with real Detective, Tirion repair and crash/resume proof.
   Historical NOPS-006A proves the narrower original integration only.
3. Passing event SonarQube gate on the submission revision. No SonarQube MCP server
   is connected; add SonarQube under `/config mcp-servers` to inspect actual results.
   The gate was not changed or weakened.
4. Remote CI success, repository visibility/event-time eligibility, completed video,
   feedback form and final submission upload. A script or a local test is not proof.

Prometheus improvements, performance regression detection, container replacement,
advanced Sonar integration, dashboards and architecture refactoring are out of scope.
The missing `gh` binary prevents GitHub CLI PR/visibility/CI inspection; ordinary Git
commit/push can still be attempted without that dependency. Publication status and
commit identity are reported by the final execution report, not predicted here.
