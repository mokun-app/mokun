# Headless / benchmark

```bash
mokun exec --output-format stream-json --permission-mode accept-edits "update the changelog"
mokun agent list --json
mokun agent run morning-briefing --text "focus on invoices"
```

`mokun exec` boots the same runtime as the app and exits `0` / `1` / `2` (completed / blocked or cancelled / failed). A chat that `mokun exec` started says "script" in the terminal client's chat list, and `mokun -c` passes it over until you have opened it (unless there is no other chat). `-m` / `--model` picks the model of that chat only. Text piped in goes along with the task, or is the task (`git diff | mokun -p "review this"`). Ctrl+C, a cancelled CI job (`SIGTERM`) or a reader that left ends the run as Stop does: its commands end with it, the chat is saved and named on stderr for `--resume`, and the process ends by that signal (`130`, `143`, `141`). A refused action leaves the exit code of a completed run at `0`: text output names it on stderr with the option that allows it. The JSON result carries `provider`, `model`, `usage` (what the provider reported), `permission_denials` and, when the run did not complete, `error` with the reason; `result` is everything this run answered (a check at the end can add to a report already given), empty when it gave no answer; boot and server log lines appear only with `--verbose` or when the run fails. `mokun agent run <name>` and `mokun agent list` start or list the agents of the **running app** through its authenticated IPC (exit `0` ok, `1` failed, `2` usage, `3` no running app); the run keeps your normal approvals and is marked as started from outside.

`mokun mcp` serves Mokun to other agents (Claude Code, Cursor, Codex) as an MCP server on stdio: list / read chats, send to a chat in the running app without moving its window, one-shot headless runs, memory search — Mokun-MCP-Server.md.
