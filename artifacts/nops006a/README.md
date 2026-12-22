# NOPS-006A execution evidence

Timestamped run directories are written by `npm run repair:demo`. A prepare-only run proves only the failing baseline, not a successful repair. Read each run's `summary.json` (when present), process exit statuses, and raw workflow/result records; never infer success from the existence of a file.

`omega-live.json` is produced by the explicitly invoked live test. Offline mock/contract tests are not live evidence. Logs redact known credential values. Disposable linked worktrees are retained under `.nightops-runs/` for inspection.
