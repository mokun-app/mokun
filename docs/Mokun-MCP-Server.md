# Mokun as an MCP server (`mokun mcp`)

`mokun mcp` (alias `mokun mcp serve`) runs an MCP server on **stdio** so other agents — Claude Code, Cursor, Codex — can read your Mokun chats, hand work to Mokun, and search what Mokun remembers. It opens no network port: it talks to the running Mokun app over the app's existing authenticated local IPC, or works from the files on disk.

## Tools

| Tool                  | What it does                                                                                                                                                                                                                                                                                                                                                                                                                       | Annotations                     |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| `mokun_list_chats`    | Chats, most recent first: id, title, last update, status (`running`, `waiting_for_user`, `failed`, `idle`), project. `query` filters by title / project.                                                                                                                                                                                                                                                                           | read-only                       |
| `mokun_read_chat`     | The latest turns of one chat as text (user, Mokun, one-line tool step summaries) plus its status. Bounded by `lastTurns` / `maxChars`; secrets are redacted like in the transcript export.                                                                                                                                                                                                                                         | read-only                       |
| `mokun_send_message`  | Sends a message to a chat **in the running app** (it shows up there). Omit `sessionId` for a new chat; `workspace` puts a new chat into that project's open window. The app window does **not** switch chats unless `reveal: true`. `wait: true` returns the reply when the turn is done (`timeoutSeconds`, max 600), otherwise `still_running` with a hint to poll `mokun_read_chat`. `clientMessageId` makes a retry idempotent. | not read-only, may change files |
| `mokun_run_task`      | One headless run in a folder through `mokun exec` (the app need not run) and its final answer. `permissionMode`: `ask` (default), `accept-edits`, `plan`. `timeoutSeconds` (default 600, max 3600) stops the run. One run at a time per server.                                                                                                                                                                                    | not read-only, may change files |
| `mokun_search_memory` | Keyword search over Mokun's saved memories: the chat space, or only the project's when `workspace` is given.                                                                                                                                                                                                                                                                                                                       | read-only                       |

## Setup

The app bundle ships the CLI next to its own Node:

```bash
MOKUN_RES=/Applications/Mokun.app/Contents/Resources/Resources
"$MOKUN_RES/node" "$MOKUN_RES/runtime/host-dist/bin.js" mcp
```

From a checkout, after `npm run build`: `node packages/host/dist/bin.js mcp` (or `mokun mcp` with the CLI linked onto your `PATH`). When started from the bundle, `mokun_run_task` hands its child the app's resource env (bundled Python, tools, models) the way the app does.

**Claude Code**

```bash
claude mcp add mokun -- /Applications/Mokun.app/Contents/Resources/Resources/node \
  /Applications/Mokun.app/Contents/Resources/Resources/runtime/host-dist/bin.js mcp
# with `mokun` on PATH:
claude mcp add mokun -- mokun mcp
```

**Codex** (`~/.codex/config.toml`)

```toml
[mcp_servers.mokun]
command = "/Applications/Mokun.app/Contents/Resources/Resources/node"
args = ["/Applications/Mokun.app/Contents/Resources/Resources/runtime/host-dist/bin.js", "mcp"]
```

**Cursor** (`~/.cursor/mcp.json` or `.cursor/mcp.json`)

```json
{
  "mcpServers": {
    "mokun": {
      "command": "/Applications/Mokun.app/Contents/Resources/Resources/node",
      "args": [
        "/Applications/Mokun.app/Contents/Resources/Resources/runtime/host-dist/bin.js",
        "mcp"
      ]
    }
  }
}
```

## How it reaches the app

- **Discovery** — every runtime the app starts writes a lease to `~/.mokun/run/<workspace-hash>-<mode>.json` (directory `0700`, file `0600`: port, pid, heartbeat, IPC token; owners `packages/runtime/src/platform/lockfile.ts` and `lease.ts`). `mokun mcp` reads the leases (`listLiveRuntimeLeases`): a runtime counts when its process is alive, the heartbeat is fresh and an authenticated `/health` reports the same IPC protocol. Companion (iPhone) runtimes are skipped. Nothing is reaped or rewritten.
- **Routing** — a chat goes to the runtime it is live in, else the runtime opened on its project folder, else the chat-space runtime.
- **Addressing, not focus** — every send carries the chat id as the IPC envelope `sessionId`. A saved chat that is not live is opened **in the background** for the send (`sendMessage` is the one method that may open a chat; the host holds it until its run has started, then the normal idle policy applies). A new chat comes from `createSession { background: true }`: the window keeps its chat. Only `reveal: true` calls `switchSession`. Reading a live chat (`peekSession`) returns its live messages, not the lagging file.
- **When is a turn done** (`mokun-mcp-server/chat-settle.ts`) — not running **and** an assistant reply exists that was not there at submit time: the reply after our own user row (sent at or after the submit). "Idle" right after the send, or while the message is queued behind a running turn, is not done.
- **App not running** — listing and reading fall back to the session store on disk (the runtime's session-store reader; JSON archive files are imported on demand); `mokun_send_message` returns an error that points to `mokun_run_task`.

## Permissions and safety

- **Send** — runs in the app under the app's rules: a permission ask or a question appears in the app (system notification when that chat is in the background). The tool then reports `waiting_for_user`; nothing is approved for you.
- **Run task** — `mokun exec` has nobody to ask: every ask is refused (fail closed), `--dangerously-skip-sandbox` is never passed, and `full-auto` is not offered. `ask` mode therefore cannot make approval-gated edits or shell commands; use `accept-edits` for file edits in that folder.
- **Secrets** — the IPC token is sent as the `X-Mokun-Token` header only; it never appears in a tool result or error. stdout carries only JSON-RPC; logs go to stderr and contain no chat or memory text.
- **Memory** — searched through the memory service on the app's own `memories.db`; the tool never writes a memory, and a missing database is not created.

Code: `packages/runtime/src/mokun-mcp-server/` (tools, backend, IPC client, settle rule, memory search), `packages/host/src/commands/mcp-serve.ts` + `mcp-run-task.ts` (host wiring).
