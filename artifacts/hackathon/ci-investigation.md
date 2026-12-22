# Hackathon CI investigation — blocked remote diagnosis

Investigation date: 2026-12-22 UTC. This is an evidence report, **not a passing-CI or passing-quality-gate attestation**.

## Scope and outcome

- Allowed repair paths: `.github/workflows/*`, `sonar-project.properties`, and this report.
- Loaded the `ci-debug` skill and used its documented normalized `tirion ci` route. Both queries returned `unsupported`: the normalized route itself requires the missing `gh` executable for this repository.
- **No remote CI run, job, failing step, log, run SHA, or Sonar quality-gate result was obtained.** No root cause can honestly be assigned from these responses. Exit status 0 from the wrapper does not mean CI succeeded.
- No speculative workflow/Sonar repair was made. Existing workflow and Sonar changes were inspected before edits and preserved byte-for-byte. No application, adapter, Spring Boot/demo, gate threshold, exclusion, secret, or configuration was changed by this investigation. No commit, push, or rerun was requested.
- Only this report was created. No approval request was held or reported by these calls.

## Checkout identity (actual output)

Command at `2026-12-22T19:46:16Z`: `git branch --show-current; git rev-parse HEAD; git remote -v`

```text
main
61f7a9c9462b1f44865c461d921536be8c3b9bae
origin https://github.com/sharad-aghara/NightOps.git (fetch)
origin https://github.com/sharad-aghara/NightOps.git (push)
```

This is the **local** main HEAD, not an independently verified current remote-main SHA. The shared checkout already contained many tracked/untracked changes. At entry, scoped diffs against HEAD were limited to pre-existing line-ending changes in `.github/workflows/sonar.yml` and `sonar-project.properties` (23 added/23 removed lines combined). `git diff --ignore-space-at-eol -- .github/workflows/sonar.yml sonar-project.properties` produced no output at `2026-12-22T19:49:39Z` and exited 0.

## Normalized CI evidence (complete response bodies)

`2026-12-22T19:46:16Z` — `tirion ci status --json`; exit 0:

```json
{
  "schema": 1,
  "command": "ci.status",
  "data": {
    "provider": "github_actions",
    "unsupported": {
      "reason": "GitHub Actions state could not be read: `gh` is not installed or not on PATH",
      "raw_command": "gh run list --commit 61f7a9c9462b1f44865c461d921536be8c3b9bae --limit 5"
    },
    "derived_verdicts": 0,
    "rerun_requested": false
  }
}
```

`2026-12-22T19:46:47Z` — `tirion ci failures --json`; exit 0:

```json
{
  "schema": 1,
  "command": "ci.failures",
  "data": {
    "provider": "github_actions",
    "unsupported": {
      "reason": "GitHub Actions state could not be read: `gh` is not installed or not on PATH",
      "raw_command": "gh run list --commit 61f7a9c9462b1f44865c461d921536be8c3b9bae --limit 5"
    },
    "derived_verdicts": 0,
    "rerun_requested": false
  }
}
```

`2026-12-22T19:47:12Z` — `command -v gh` returned no path, exit 1. `command -v tirion` returned `/home/sharad_aghara/.tirion/cache/global/self-command/9a2076211fd0415e/tirion`. The skill's prescribed raw command above could not be executed because `gh` is absent. No replacement CLI, API, installation, or fabricated log evidence was used. There was no job ID with which to request `tirion ci log`.

## Workflow and Sonar observations (local only)

The existing workflow is `SonarQube Analysis`, job `sonarqube` / `SonarQube Scan`, on main pushes and opened/synchronize/reopened pull requests. It checks out full history using `actions/checkout@v4`, then invokes `SonarSource/sonarqube-scan-action@v7` with the `SONAR_TOKEN` secret reference and **retains `-Dsonar.qualitygate.wait=true`**. Properties remain:

```properties
sonar.organization=sharad-aghara
sonar.projectKey=sharad-aghara-NightOps
sonar.sources=src
```

These are configuration observations, not proof that a scan ran or the project/gate is accessible. SonarQube MCP is not configured in this task's environment; no actual gate, analysis ID, conditions, metrics, or server-side project visibility were read. No gate weakening, coverage exclusion, test exclusion, or failure masking was introduced.

## Current repository visibility and OSS prerequisites

A supported `webfetch` of `https://github.com/sharad-aghara/NightOps` at **`2026-12-22T19:49:18.022Z`** returned HTTP **200**. The retrieved public document explicitly contained **`NightOps Public`**, a `main` branch listing, and repository files. This is direct public-page visibility evidence, separate from CI access; it is not a workaround for reading CI logs.

- Source: <https://github.com/sharad-aghara/NightOps>
- Tool citation: `webfetch-1`.
- Retrieved document SHA-256: `7ed2933b0bf1439e51efa17bbb1448944cd3f39ab9d170652dc95e97d068f829`.
- Exact relevant excerpt: `NightOps Public Notifications You must be signed in to change notification settings`.
- The page lists a `License` link but that alone does not prove a valid published OSS license. At `2026-12-22T19:47:12Z`, `git show HEAD:LICENSE` printed only `MIT License`; the committed local baseline lacked the actual grant/disclaimer. At `2026-12-22T19:50:02Z`, a separate read observed full MIT text in the shared working-tree `LICENSE` (concurrent work, not this task's edit), while `package.json` still reported `ISC` at that instant. These are timestamped local observations, **not proof of the license currently published on remote main**.
- Public visibility is verified at the retrieval time. Valid published OSS licensing, Sonar project eligibility/visibility, and a passing main quality gate are **not all verified**. No specific hackathon eligibility rule set was supplied, so overall qualification is not claimed.

## Local checks and preservation

`2026-12-22T19:47:12Z` — `git diff --check -- .github/workflows sonar-project.properties` exited **2** on the already-present CRLF changes: workflow lines 1–21 and properties lines 1–2 were reported as trailing whitespace. Representative actual output:

```text
.github/workflows/sonar.yml:1: trailing whitespace.
+name: SonarQube Analysis
sonar-project.properties:1: trailing whitespace.
+sonar.organization=sharad-aghara
scoped_diff_check_exit=2
```

The excerpt omits the terminal carriage returns. This is a pre-existing local whitespace finding, **not an evidenced remote CI root cause**; files were not normalized over someone else's edits. At `2026-12-22T19:50:02Z`, preservation hashes were:

```text
.github/workflows/sonar.yml bytes=474 sha256=f6d6bfc0be85e19d4b8f715b16f1caeac3de36b7bbf7113cb5c9108817dfbe13
sonar-project.properties bytes=92 sha256=2743c83c06b038102f3fe0d306cda363c19b49a024b22bf30b30c319a61ca9d2
```

Local tools reported Node `v22.24.0` and npm `10.9.9`. Application tests/builds were not run by this scoped investigation: no readable failing CI step exists to match, and no executable source/workflow change was made.

At `2026-12-22T19:56:14Z`, `git diff --no-index --check /dev/null artifacts/hackathon/ci-investigation.md` emitted no whitespace diagnostics and exited 1 (the non-index comparison reports a new/different file). At `2026-12-22T19:56:33Z`, a direct Node validation exited **0**, with actual output:

```text
PASS: report has no trailing spaces/tabs and ends with a newline
PASS: unchanged .github/workflows/sonar.yml sha256=f6d6bfc0be85e19d4b8f715b16f1caeac3de36b7bbf7113cb5c9108817dfbe13
PASS: unchanged sonar-project.properties sha256=2743c83c06b038102f3fe0d306cda363c19b49a024b22bf30b30c319a61ca9d2
```

## Blockers and next steps

1. Make the documented `gh` dependency available through the operator's normal environment process; this task did not install tools or change authentication. Re-run normalized status/failures against the actual published main SHA, then read each failing job ID's log and repair only evidenced causes.
2. Read the actual Sonar quality gate through an authorized configured integration or the real successful/failed scan logs. Do not interpret missing evidence as a passing gate.
3. Parent should reconcile and publish the OSS license/manifest work, verify the license on remote main, and publish the existing intended changes. This task owns neither licensing edits nor commits/pushes.
4. After publication, record the exact remote main SHA and run URL, completed CI conclusions, and actual gate status. Until then, main passing and full qualification remain unverified.

Assumptions: preserve all pre-existing shared work, including CRLF-only scoped diffs; do not infer remote state from local HEAD or a public code page; prefer an honest blocked report over unevidenced CI changes. There are no pending approval numbers from this investigation.
