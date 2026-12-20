# Verification & quality

See **Verification Harness** for the full reference.

Model-facing tools: `workspace_verify_project` (typecheck, lint, tests, package audit; optional `checks` — consistency, contract, quality, perf, integration, asset integration, web smoke, package security) and `workspace_browser_verify` (builtin Playwright).

**Harness automation:** `[AUTO VERIFY]` after every write batch, again at 2 and 5 changed files, and at Done; Done checks (compile floor + affected tests) hold Done only for failures this run caused; behavioral recipes for HTML pages report what they saw; `.mokun/regressions.json` regression ledger; Heuristic scans report as notes, they never block; `workspace_verify_project` succeeds on fact checks only.
