# NightOps — an evidence-backed repository night shift

NightOps tackles a recurring developer chore: detecting a failing regression while
maintainers are offline and preparing a reviewable repair rather than an unverified
success message. An Omega workflow coordinates monitoring, a model-powered Detective,
a real Tirion CLI Mechanic, independent test verification, and source-diff evidence.
Repairs are confined to explicitly authorized source files in disposable Git worktrees;
regression tests are protected and candidates are never automatically merged.

The morning handover includes checks, failures, repair disposition, evidence locations
and unresolved work in Markdown and JSON. Persistent Omega checkpoints and shift
state support bounded recovery without blindly replaying interrupted repairs.

Genuine historical NOPS-006A records show an Omega invocation and Tirion repair with
failing-before/passing-after regression results, a nonempty source diff, unchanged
tests and no unauthorized file changes. Recovery verifies offline contracts and a
real seeded cart failure; it does not claim a newly completed live cart shift.

Built using Tirion; runtime orchestration uses @future-agi/omega-core. The sample
regression is deliberately seeded and is not a production outage. Six-hour execution,
live pull-the-plug qualification, a passing main-branch SonarQube gate, final demo video
and feedback submission still require genuine event evidence before full eligibility
can be claimed. See recovery-qualification.md for the current boundaries.
