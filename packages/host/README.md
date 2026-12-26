# @mokun/host

Purpose:

- Hosts the `mokun` terminal entrypoint (GUI server, headless agent, companion mode).

Boundaries:

- Composition root only — agent loop, tools, providers, and IPC live in `@mokun/runtime`.
- Shared config/types come from `@mokun/core`.

Failure modes:

- Missing provider/config should report actionable startup diagnostics.
