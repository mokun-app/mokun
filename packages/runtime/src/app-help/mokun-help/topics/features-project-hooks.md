# Project hooks

`.mokun/hooks.json` — lifecycle hooks (shell commands) that can block a tool, rewrite its input, or add context:

- Events: `SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `PostToolUseFailure`, `PostToolBatch`, `Stop`, `SubagentStop`, `PreCompact`, `Notification`, `SessionEnd`
- Project hooks run only after you approve them; the approval pins the config and the scripts it runs
- Managed and user-level hook files; Claude Code hooks are imported read-only behind a separate approval
- Editable in the app or via IPC

Implementation: `packages/runtime/src/agent/hooks/project-hooks.ts`
