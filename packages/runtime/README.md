# @mokun/runtime

Purpose:

- Agent orchestrator, provider gateways, tools, skills, memory, MCP, IPC — the core backend.

Boundaries:

- No client rendering concerns (Swift / iOS own UI).
- Internal imports use relative paths; public surface is `packages/runtime/src/index.ts`.

Failure modes:

- Provider outages must degrade predictably and preserve local state.
- Harness planes (airlock, policy, evidence, world) default to enforce; tests opt out explicitly.
