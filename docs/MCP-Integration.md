# MCP Integration

Mokun supports the **Model Context Protocol (MCP)**, allowing you to extend the agent's capabilities with external tools provided by MCP servers.

---

## Configuration

MCP servers are configured in `<configDir>/mcp.json` (global, all projects — `~/Library/Application Support/mokun/mcp.json` on macOS) and in `.mokun/mcp.json` in your workspace (project-scoped). Drop-in fragments in `.mokun/mcp.d/*.json` and the MCP servers of enabled Claude Code plugins are merged too. A repository that ships another tool's config is read as well, read-only: `.vscode/mcp.json`, `.cursor/mcp.json` and `.mcp.json` (Claude Code), later winning over earlier, and everything under `.mokun/` winning over all of them (the merge records a warning for a name clash). A VS Code server that uses an `${input:…}` placeholder is skipped with a warning, since only VS Code can ask for it. Mokun never writes these files; in the project's server list they appear as read-only rows, and switching one off for the project goes into the project's `projectDisabledMcpServers` (`mcp/foreign-repo-config.ts`); `mokun mcp status` prints the merged result exactly as the app starts it — repo servers still waiting for your trust and repo servers that use a built-in server's name are listed separately (command summary only, never env or header values) — and `mokun mcp build` writes it to `.mokun/mcp.effective.json` for inspection. That file is informational — nothing starts servers from it — and because it lives in the workspace while merging your global config, every env and header value and an OAuth `clientSecret` are written as `"<redacted>"` (keys kept), as are secret-shaped args and URLs.

The canonical file format (`contracts/mcp.schema.json`) is a `servers` array:

```json
{
  "schemaVersion": "1.0.0",
  "servers": [
    {
      "name": "my-tool",
      "transport": "stdio",
      "enabled": true,
      "timeoutMs": 30000,
      "command": "node",
      "args": ["/path/to/server.js"],
      "env": { "API_KEY": "your-key" }
    },
    {
      "name": "linear",
      "transport": "streamable-http",
      "enabled": true,
      "timeoutMs": 30000,
      "url": "https://mcp.linear.app/mcp"
    }
  ]
}
```

The Claude Desktop / Cursor shape (`{ "mcpServers": { "<name>": { … } } }`) is accepted when a file is read, and **Add custom connector** also takes VS Code (`servers` map), Cursor (`url` + `headers`) and single-server objects (`normalisePastedServer` in `packages/runtime/src/mcp/mcp-server-manager.ts`). Mokun writes the canonical shape.

### Configuration fields

| Field            | Required | Description                                                                                             |
| ---------------- | -------- | ------------------------------------------------------------------------------------------------------- |
| `name`           | Yes      | Server id (tools are exposed as `mcp_<name>_<tool>`)                                                    |
| `transport`      | Yes      | `stdio` or `streamable-http` (`sse` is refused, see below)                                              |
| `enabled`        | Yes      | `false` keeps the entry without starting the server                                                     |
| `timeoutMs`      | Yes      | Request timeout in milliseconds (100–300000; pasted entries default to 30000)                           |
| `command`        | stdio    | Executable to run — use an absolute path if it is not on the GUI app's `PATH`                           |
| `args`           | No       | Command-line arguments (`~/` is expanded)                                                               |
| `env`            | No       | Environment variables for this server                                                                   |
| `cwd`            | No       | Working directory for a stdio server; see _Working directory_ below                                     |
| `startInProject` | No       | `true` starts a stdio server in the workspace folder; see _Working directory_ below                     |
| `url`            | remote   | Endpoint of a `streamable-http` server                                                                  |
| `headers`        | No       | Static request headers (sent to the typed origin only)                                                  |
| `oauth`          | No       | `clientId`, `clientSecret`, `clientMetadataUrl`, `scope`, `grantType`, `callbackPort` — see OAuth below |
| `disabledTools`  | No       | Raw MCP tool names hidden from the model; new tools stay enabled until listed                           |

**SSE is no longer supported.** An `sse` entry stays listed and fails to connect with an error that names the fix: set `transport` to `streamable-http` and use the server's Streamable HTTP URL.

### Working directory

A stdio server starts in a Mokun-owned folder by default, not in your workspace, so a repo's `.npmrc`, `node_modules` or `pyproject.toml` cannot steer an `npx -y` / `uvx` launcher. Three things bring the project in, all written in your own config:

- **Relative paths mean the project.** An argument that is `.`, `..` or starts with `./` or `../` (also after `--flag=`) resolves to the workspace folder, so a filesystem server configured with `"."` serves your project while the launcher itself still starts in Mokun's folder. Bare words (`src`, `@scope/pkg`, `3000`) are never touched. The same applies to a relative `command` and to a relative `cwd` (`"cwd": "."` or `"cwd": "tools"` means the project or a folder inside it). Each workspace gets its own server process, so the path always means the folder of the chat that started it (`mcp/launch-path.ts`).
- **Start in project folder.** The per-server switch in the connector's editor stores `"startInProject": true` and starts the server with the workspace as its working folder, the same as `"cwd": "${workspaceFolder}"`. Turn it on only for servers that must run inside the project: files there can then influence how the server starts. An explicit `cwd` wins over the switch.
- **`${workspaceFolder}`** is the written form: `"cwd": "${workspaceFolder}"`, or in `args` (`~` expands too).

**Fields the editor does not show** (`args`, `env`, `headers`, `cwd`, `timeoutMs`) are kept on save when the JSON leaves them out. To remove one, name it empty in the JSON (`"args": []`, `"env": {}`). Changing the address (`url`) or the `command` drops the stored headers, env, arguments, working directory and OAuth client secret, so secrets never travel to a new host or program.

A repo server you approved for this workspace starts in the workspace. In a repo file none of these changes anything: `cwd`, `startInProject` and the scripts the command line names are part of the launch digest, so the server still waits for trust.

### Project servers need trust

Servers that come from the repository — `.mokun/mcp.json`, `.mokun/mcp.d/`, another tool's repo file, or a Claude Code plugin — are **pending** until what they launch is trusted: either your global config holds a server of the same name that launches identically, or you approved exactly this launch for this workspace. Launch means command, args, cwd, env, URL, headers and OAuth client; `enabled`, timeout and disabled tools do not count. Trust is keyed by what runs, not by the name (the MCPoison class): any later change to the repo entry makes it pending again, and a repo server that reuses a global name but launches differently waits too while your global version keeps running. Trusting stores an approval record — workspace, server name and a digest of the launch — in `<configDir>/mcp-project-trust.json`; it never copies the server into your global `mcp.json`, so it applies to this workspace only. The dialog sends back the digest of the launch it showed, and the runtime approves nothing if the repo file changed in between. Names of Mokun's built-in servers are reserved: a repo server with such a name never runs. Approving one runs Mokun's own server of that name in this workspace, also when it is switched off in the app; a change to the repo entry asks again. The review shows command or URL plus the _names_ of env variables and headers; their values never leave the runtime (`toPendingMcpServerWire`, shared fixture `contracts/mcp-pending-trust-wire.json`). **Block unticked** records the refusal in the same file; block and trust replace each other, and switching a blocked server on in the project's connector list takes the block back, so it is asked about again. Consent never lives in the repo (`mcp/project-trust.ts`).

---

### Credentials and `${secret:…}`

A credential `env` or `headers` value (a token, key, password, an `Authorization` header) is not kept in `mcp.json`. When a server is added or edited, Mokun stores the value in a sealed vault (`<config>/mcp-secrets.json`, AES-256-GCM, data key in the OS secure store; `mcp/mcp-secret-vault.ts`) and the file holds `${secret:<id>}`. The reference is expanded only when the server starts or is probed. An edit that sends the reference back keeps the stored value; a new value replaces it, and a removed or edited-away reference deletes its vault entry. `mcp.json` is written owner-only (0600). Plaintext values from older files, global and project, are sealed once when a server stack is built; foreign repo files (`.mcp.json`, `.cursor/mcp.json`, `.vscode/mcp.json`) are only read, never rewritten. Without a secure store, the vault seals under a key derived on this machine once the user agreed (or `MOKUN_SECRET_STORE=file`); without that consent new values are held in memory for the session only, and older plaintext entries are left as they are rather than lost at the next restart.

Other placeholders, also expanded at start: `${env:NAME}`, `${NAME}` and `${NAME:-default}` read the Mokun process environment (upper-case names only, so `${workspaceFolder}` is untouched). The vault is not part of a backup. On another machine or after a restore the reference has no value: the server reports the missing secret and the user enters it again in the server's settings.

## Reloading

Edits made on the Connectors page (sidebar) or in a project's settings (add, edit, toggle, remove, per-tool switches) take effect without a restart: the bridge is rebuilt from the merged config and the new tool list reaches every live chat (`packages/host/src/gui/mcp-lifecycle.ts`). Servers are not spawned at boot — they start on the first message or MCP settings edit. Hand edits of `mcp.json` are picked up at the next reload (toggle a server, or restart the app).

---

## Using MCP tools

**Settings vs chat session.** The Connectors pages define the _pool_: connected servers that are not disabled in settings (the project toggle **Use MCP servers in this project** turns the whole pool off). Disabled servers are omitted from the model catalog and cannot be turned on (`enable_mcp_server` is rejected), even if their tools linger for a moment after a toggle. Auto-attached servers such as CodeGraph stay in the pool unless you disable them. In a chat, every pool server starts **off** (code mode's auto-attached CodeGraph excepted). You can pin one in the composer picker (a per-session pin, never an app setting), or the model can load it for that session with `enable_mcp_server`; a loaded server stays on the tool block until the next history compaction (`tools/mcp-server-hold.ts`).

**Hybrid route: small servers load, large servers are searched.** How the model reaches a server is one policy, `resolveMcpServerRoute` (`tools/mcp-tool-policy.ts`), the same for every model:

- **native** — a server with at most `MCP_NATIVE_ROUTE_MAX_TOOLS` (12) tools, or one you pinned (composer / inspector picker, standing pins such as CodeGraph). `enable_mcp_server` appends its `mcp_<server>_<tool>` schemas to the tool block once (one KV re-prefill). Loading a connector you set up and switched on asks nothing in any approval mode but plan: it changes only the chat's tool set, and every call of its tools asks on its own (see **Approval** below).
- **call** — every other server. Its schemas never enter the tool block: the model calls the two fixed builtins `search_mcp_tools` (ranked matches with `inputSchema`, `schemaDigest`, read-only hint, `status`, `hint`) and `call_mcp_tool` (`{name: "server/tool", arguments, schemaDigest?}`). `enable_mcp_server` on such a server answers `use_search`. The route only decides what may enter the tool block: `call_mcp_tool` runs a tool of either route under its own `mcp_<server>_<tool>` identity, so a search hit on a small server works without loading it first, and a server whose standing pins put only some tools on the wire (Playwright's core browser ops) is listed in the tool context as `4 loaded, the rest via search`.

`call_mcp_tool` is admitted at call time (`agent/mcp-capability-call.ts`): arguments are validated against the server's own schema (JSON-stringified objects are decoded), a changed `schemaDigest` answers `schema_changed`, an unknown or settings-disabled name answers the same `unknown_tool` bytes. An admitted call is rewritten into the inner `mcp_<server>_<tool>` call with the same call id before the guard spine (`agent/orchestrator/capability-call-admission.ts`), so PreToolUse hooks, plan mode, the permission dialog and its always-allow list, result budgets, labels and explore sub-agents' read-only rule all apply to the inner tool — the history still shows the model's `call_mcp_tool` call. Search ranking is deterministic lexical scoring over the bridge's cached tool list (`tools/mcp-capability-search.ts`); both schemas sit on the fixed chat surface (Integrations group) and the code surface, never on the iOS companion.

**Chained calls in one program (`run_mcp_script`).** For several dependent calls, loops over results or large results the model only needs a part of, it can write one short JavaScript program instead of a call per step: `await mcp.call("server/tool", args)` takes the same names and arguments as `call_mcp_tool`, a JSON result arrives parsed, a failed or refused call throws, and only the program's `return` value and `console.log` lines (plus a call count and the failed calls) come back to the model. The program runs in its own Node process with the permission model on (no files, network, child processes or workers) inside a `vm` context without `eval` (`tools/mcp-script-engine.ts`); its compute budget counts only time between calls, and a program may make at most `MCP_SCRIPT_MAX_CALLS` calls. Each call is resolved like `call_mcp_tool` (live tool, the server's own schema; native-route tools too) and runs as a [nested call](Glossary.md#nested-call) under its real `mcp_<server>_<tool>` name, so the permission dialog, PreToolUse hooks and plan mode judge every call, and each result enters the provenance ledger — a later write that reuses fetched text still asks. A connector that is not connected cannot be connected from inside a program (`needs_connection`).

**Protocol revision.** Streamable HTTP servers are probed with `server/discover` and spoken to in the 2026-07-28 revision when they support it, with the 2025 `initialize` handshake as fallback. A stdio server starts on `initialize` (no sibling probe process); one that refuses it with `UnsupportedProtocolVersion` is reopened on the 2026-07-28 revision, and that verdict is reused for later connects of the same launch (`mcp/mcp-capabilities.ts`).

**Skills from MCP servers (Skills extension, SEP-2640).** Mokun declares `io.modelcontextprotocol/skills` and, whenever a project's servers connect or a server announces a changed resource list, mirrors the skills each connected server serves (`mcp/mcp-skill-mirror.ts`). Every file is read through the SDK's `SkillsClient`, which checks it against the server's entry (size, SHA-256 digest, `SKILL.md` frontmatter); a skill with one failing file, a path outside its folder or more than `MAX_MIRRORED_SKILL_BYTES` is left out and logged. The verified files go to Mokun's project state (`<config dir>/projects/<id>/mcp-skills/<server>/<skill>/`, never the project), so discovery lists them as `remote` skills named `<server>:<skill>`. Like every installed skill they are available while **Use skills** is on. A server's skill is trusted like its tool descriptions and no further — its text passes the server-declared-text sanitizer, a `remote` skill never runs hooks, its `` !`command` `` lines are never run at load, and a server whose tools await approval contributes no skills. The mirror goes when the server is disabled or removed and when the project's MCP stack is released; such a skill cannot be deleted from the Skills pane.

**Connector discovery.** `search_mcp_tools` also returns catalog connectors (`mcp/connector-catalog.ts`) you have not connected, with status `needs_connection` (`needs_auth` when added but not signed in). Connecting is never silent: `call_mcp_tool` (or `enable_mcp_server`) on such a connector asks you in the chat ("Connect Linear?") through the normal question bar; approving runs the same add as the Connectors tile, and the browser sign-in starts.

**Sub-agents** use the parent session's MCP tools; `explore` agents get only tools declared read-only (`readOnlyHint`, or a host-declared read-only server such as the code index).

**Prompts, resources and elicitation.** A server's prompts appear as slash commands `/mcp__<server>__<prompt>` in the composer. Servers that advertise resources or prompts get synthetic `mcp_<server>_list_resources` / `mcp_<server>_read_resource` / `mcp_<server>_list_prompts` tools (`mcp/mcp-resource-prompt.ts`). `elicitation/create` requests are asked through the normal question bar (`mcp/mcp-elicitation.ts`). Roots are the workspace plus every live chat's working folder, and for a stdio server also every existing folder its launch arguments name (`--flag=` values included): a server may let `roots/list` replace its command-line folders, so a folder the user configured stays reachable (`withConfiguredRoots`, `launchNamedFolders`). Mokun does not offer `sampling`: a server-driven side request would evict the local KV slot.

**CodeGraph.** In code mode, Mokun auto-attaches a `codegraph-workspace` server (`codegraph serve --mcp -p <workspace>`, started by the bundled Node from the vendored `packages/codegraph`; launcher `packages/host/src/gui/codegraph-launch.ts`, index lifecycle `codegraph-manager.ts`) unless you configured your own CodeGraph server. Its tools ride along in every code session. Chat mode does not auto-attach it.

**Context7** (bundled, code surface only) is the parallel path for _external_ library/framework documentation. It is offered like any other connected server: its tools and descriptions come from the MCP inventory; no prompt block names it.

---

## MCP Apps (inline views)

Mokun hosts the MCP Apps extension (`io.modelcontextprotocol/ui`). GUI hosts declare it in the client capabilities (`extensions: { "io.modelcontextprotocol/ui": { mimeTypes: ["text/html;profile=mcp-app"] } }`, `mcp/mcp-capabilities.ts`, `mcpApps: true` in `host/src/gui/mcp-lifecycle.ts`); headless hosts do not.

- **Binding.** A tool binds a view with `_meta.ui.resourceUri` (`ui://…`; legacy `_meta["ui/resourceUri"]`). `_meta.ui.visibility` (`"model"` / `"app"`, default both) decides who sees it. App-only tools never enter a model tool block: `McpToolBridge.getTools` drops them once per listing (`isModelVisibleMcpTool`, `contracts/mcp-app-meta.ts`), so the schema block stays byte-stable; the bridge keeps every listed tool for the view.
- **Result.** A call to a tool with a view returns the same model text as before. The preserved `CallToolResult` (`content`, `structuredContent`, `_meta`, `isError`; ≤ 1 MiB) rides the GUI-only dual-channel field `mcpApp` (`agent/airlock/dual-channel.ts`) → `presentation.mcpApp` on the tool message (store only; the light wire drops `result`) and the binding on the rail step. Errors (`isError`) and oversized results keep the text result only.
- **Resource.** The `ui://` resource is read with `resources/read`, must be `text/html;profile=mcp-app` (text or base64), ≤ 512 KiB, cached per server + URI (`mcp/mcp-app-resource.ts`). Declared origins in the resource's `_meta.ui.csp` (`connectDomains`, `resourceDomains`, `frameDomains`, `baseUriDomains`) are validated (fixed HTTPS origins or loopback HTTP, ≤ 16 per list) and turned into a deny-by-default CSP by `buildMcpAppCsp` (`tools/artifact/artifact-network-policy.ts`). Permissions and dedicated origins (`_meta.ui.permissions` / `domain`) are not granted.
- **Host page.** IPC `getMcpAppView { toolCallId, theme? }` (session-scoped) builds ONE self-contained page (`mcp/mcp-app-host-page.ts`): inline bootstrap, no external requests, the view in an opaque `sandbox="allow-scripts"` `srcdoc` iframe with the CSP first in its head (the page carries the same CSP). The tool is never re-run. Protocol subset: `ui/initialize` → `ui/notifications/initialized` → host sends `ui/notifications/tool-input` + `ui/notifications/tool-result`; `ui/notifications/size-changed`; `tools/call`; `ui/open-link` (http/https only); `ui/request-display-mode` (always `inline`); `ping`; logging accepted and dropped; every other request (`ui/message`, `ui/update-model-context`, `resources/read`, sampling) answers -32601.
- **View tool calls.** IPC `callMcpAppTool { toolCallId, name, arguments }` (session-scoped, desktop clients only) admits only a tool of the view's own server that is app-visible, `readOnlyHint: true`, not `destructiveHint`, bound to no other view, not disabled in settings and allowed outright by permission rules (deny or ask rules refuse — a view has no approval dialog). The server is read from the stored step, never from the client.
- **Clients** are transports. Mac: `McpAppInlineCard` (`Views/Chat/McpAppInlineView.swift`) — non-persistent WKWebView, `mokunMcpApp` message handler, artifact navigation policy, auto height, Retry. Tauri: `McpAppCard` frames the page from the native `mokun-mcp-app:` scheme (`src-tauri/src/mcp_app_view.rs`, `sandbox allow-scripts` response CSP; an `about:srcdoc` frame would inherit the app CSP and block the inline bootstrap). iOS companion: a "open on your Mac" note under the step. Wire fixture: `contracts/mcp-app-wire.json`.

---

## Managing servers in the UI

The **Connectors** page (a sidebar row under Automations) holds the connectors of every chat, a project's home → Settings → **Connectors** those of one project. They show:

- All configured servers with their connection status (connected / disconnected / disabled)
- The number of tools each server provides, with per-tool switches (`disabledTools`)
- Per-server enable/disable toggle
- **Add custom connector** (paste a server URL, an install command or link, or JSON; or open an `.mcpb` bundle; global or project scope) with **Test connection**
- Edit server JSON, remove server
- Pending project servers waiting for trust (**Review** shows them all in one dialog with empty ticks: **Start** the ticked ones, **Block unticked**, or **Not now**, which leaves them waiting)

### What the add panel reads

Pasted text goes through one reader, `packages/runtime/src/mcp/mcp-paste-text.ts`, which hands every form to the JSON normalizer (`mcp-config-normalize.ts`), so a field one form understands is never dropped by another:

- **Server JSON** — Claude Desktop / Claude Code / Cursor `mcpServers`, VS Code `servers`, Cline, FastMCP, a bare server object, Mokun's own file.
- **A server URL** — `https://mcp.example.com/mcp` becomes a Streamable HTTP server named after the host (a path ending in `/sse` is the legacy SSE transport).
- **An install command** — `claude mcp add [-t http] [-e KEY=value] [-H "Name: value"] <name> <url | -- command args…>` (also `gemini`, `qwen`, `codex mcp add`, `claude mcp add-json <name> '<json>'`), `code --add-mcp '<json>'`, or a bare launch line such as `KEY=value npx -y some-mcp-server`. A leading `$ ` prompt is ignored; flags after the launched program stay its arguments.
- **An install link** — `cursor://…/mcp/install?name=…&config=<base64>`, `vscode:mcp/install?<json>` and the `vscode.dev` / `insiders.vscode.dev` redirect badges.

A name the paste does not give comes from the host or the launched package (`@scope/server-files` → `files`). Text that is none of these (a sentence, several commands) is refused with the list of accepted forms.

### MCP bundles (`.mcpb`)

An MCP Bundle (`.mcpb`, also `.dxt`) is a zip with a `manifest.json` and the server's code. **Open .mcpb…** in the add panel, a file dropped on it, or a bundle opened from the Finder (Mac) shows the bundle's name, version, author, declared tools and its `user_config` questions (text, secret, number, switch, folder or file, several folders); answers are checked against the manifest (required, `min` / `max`) and defaults resolve `${HOME}`, `${DESKTOP}`, `${DOCUMENTS}`.

Install (`previewMcpBundle` / `installMcpBundle`, `packages/runtime/src/mcp/mcpb-install.ts`) is pinned to the previewed archive digest, extracts through the backup plane's validated zip reader (no links, size caps) and places the bundle in `<config dir>/mcp-bundles/<name>/`; installing the same name again replaces it. The manifest's `mcp_config` (with the platform override for this OS) is resolved once into an ordinary stdio entry: `${__dirname}`, `${user_config.KEY}` and the folder variables are substituted, a `multiple` answer used as a whole argument becomes one argument per value, a command written relative to the bundle runs the bundle's file (`.exe` implied on Windows for `binary`), `uv` bundles without `mcp_config` run `uv run --directory <bundle> <entry_point>`, and `cwd` is the bundle folder. From there it is a server like any other (same spawn, env filter, scope and trust); secret answers land in its `env` in `mcp.json`, like a pasted key. A server that runs plain `node` uses the user's Node when one is on the PATH, else the Node Mokun ships (`buildRichPath` in `mcp-child-env.ts`). A signed bundle's signature block is cut off before extraction and not verified. Removing an app-wide bundle server removes its folder; a bundle whose `compatibility.platforms` excludes this OS is shown but not installed.

**Bundled servers** (shipped with Mokun) appear in the same list with a BUNDLED badge. They can be toggled on or off and have their tools switched like any other server, but cannot be edited or removed. Both ship turned off:

| Server      | Package / source                                                 | Surfaces    | Default |
| ----------- | ---------------------------------------------------------------- | ----------- | ------- |
| `wikipedia` | [`wikipedia-mcp`](https://github.com/timjuenemann/wikipedia-mcp) | code + chat | off     |
| `context7`  | [`@upstash/context7-mcp`](https://github.com/upstash/context7)   | code only   | off     |

Add new bundled servers in `packages/runtime/src/mcp/bundled-mcp.ts` and hoist the npm package in `scripts/resolve-bundle-deps.mjs` + a Resources wrapper in `scripts/bundle-runtime.sh`.

A bundled definition can declare `readOnly` (the host marks every tool read-only: low risk, plan mode, read-only sub-agents) and `researchSearch` (`{ tool, queryArgument }`: the server answers a query with linked results). `wikipedia` declares both: while it is on and connected, `deep_research` searches it beside the web and reads its links like any search hit (`packages/host/src/gui/research-search-wiring.ts`). The call is the host's, so it passes the same host tool policy as an MCP App view (`mcp-host-tool-policy.ts`): the server and tool are on in settings and a permission rule allows the tool outright; ask or deny leaves the source out. The bundled `wikipedia-mcp` searches the English Wikipedia only.

**Connector catalog** (the **Connectors** page) is a curated recipe list of 77 remote services — not a plugin store. Owner: `packages/runtime/src/mcp/connector-catalog.ts` (+ `connector-icons.ts` for the vendors' official SVG marks — Simple Icons or the vendor's own brand assets, each with its source; sanitized to static shape markup, ratcheted in `connector-catalog.test.ts`), served over `listMcpConnectorCatalog`. Tiles write a Streamable HTTP URL into global `mcp.json` and rely on Mokun’s existing OAuth loopback (`oauth-provider.ts`). Connect is **Connected** only when that same server name **and** catalog URL are installed; a same-name server with a different URL stays Connect and overwrites the recipe. Connect returns after the write (`waitForAttach: false`); Add Server still waits for attach. The provider login opens in the browser when the server supports dynamic client registration (PayPal, Linear, Notion, GitLab, Supabase, Canva, …). Every tile is one-click: authorization servers without DCR never open a browser, so they have no tile — GitHub Copilot, Slack, HubSpot and Asana v2 MCP are in that class, and Figma's DCR admits only allowlisted client names (verified 2026-10-10; they stay reachable through Add Server with a pre-registered OAuth client, `clientId`/`clientSecret`). A new tile needs live evidence that the authorization server registers Mokun's loopback client and serves its authorize page; a server that only offers CIMD stays out (Mokun hosts no metadata document). Official Google Workspace (Gmail, Drive, Calendar, …) and Google Cloud (BigQuery, Maps) remotes sign in at `accounts.google.com`, which has no DCR or CIMD — they need a GCP OAuth client id/secret, so they stay out of the catalog. Microsoft Work IQ (`workiq.svc.cloud.microsoft/mcp`: Outlook, Teams, SharePoint, OneDrive) and Azure DevOps (per-organization URL) sign in through Entra ID, which has no DCR or CIMD either. The loopback callback page uses the Mokun app icon (not the MCP protocol mark), Palatino, and cream/ink. Connect does **not** pin the server on a chat prefix.

---

## Remote servers and OAuth

Remote servers (`streamable-http`) attach `MokunOAuthProvider` (`packages/runtime/src/provider/oauth/oauth-provider.ts`), dormant until the server answers 401.

**Client registration priority** (the SDK walks it when no client is cached):

1. `oauth.clientId` (+ optional `clientSecret`) — a pre-registered client;
2. `oauth.clientMetadataUrl` — an https Client ID Metadata Document (CIMD) you or your org host; used only when the authorization server advertises `client_id_metadata_document_supported`. Mokun hosts no CIMD of its own (it has no stable https origin), so CIMD is opt-in per server;
3. Dynamic Client Registration;
4. none of the above → the connect fails with a message naming the `oauth` fields to set.

`oauth` is accepted in pasted server JSON (`clientId`, `clientSecret`, `clientMetadataUrl`, `scope`, `grantType`, `callbackPort`) and in `mcp.json` (`contracts/mcp.schema.json`).

**Loopback callback port.** The browser lands on `http://127.0.0.1:<port>/callback` on an ephemeral port that changes every launch. Dynamic registration therefore submits both the current URI and the portless `http://127.0.0.1/callback` pattern — RFC 8252 §7.3 requires an authorization server to allow any loopback port at request time (§8.4: a loopback redirect matches exactly except for its port). The registered URI is stamped in the per-server state: when the cached client was registered against a different port than the one bound now, and no refresh token keeps it alive, the registration is replaced before the browser opens, so an authorization server that matches redirect URIs exactly never sees a stale port. An authorization server that insists on one exact port can pin it with `oauth.callbackPort` (1024–65535): Mokun binds that port for the callback and falls back to an ephemeral one when it is busy.

**Token storage** (`provider/oauth/mcp-oauth-store.ts`, `utils/os-secret-store.ts`). Per-server state lives in `<config>/mcp-oauth/<server>.json`. When an OS secure store is available — the login Keychain via `/usr/bin/security` on macOS, the Secret Service via `secret-tool` on Linux, CurrentUser DPAPI via the system `powershell.exe` on Windows (blob in `<config>/secrets/`, one backend for the GUI sidecar and headless `mokun exec`, so both read the same key) — tokens, the registered client and the PKCE verifier are sealed (AES-256-GCM) under one data key that lives only in that store; the file keeps the sealed blob plus non-secret metadata (discovery state, the registered loopback redirect). Existing plaintext files migrate on first load (key created and read back first, sealed document verified, then tmp+rename — a crash leaves either the old or the new file). Without a store (no `secret-tool`/session bus or `powershell.exe`, a redirected `$HOME` as in isolated evals, `MOKUN_SECRET_STORE=file`, and the test suite) the state is sealed under a local key only after the user's consent (the settings prompt, or `MOKUN_SECRET_STORE=file`) and is otherwise held in memory for the session, never written in the clear. The runtime talks to the store itself because provider keys' client-injection path cannot carry runtime-rotated refresh tokens or serve headless `mokun exec`. Backups never include `mcp-oauth/` or `secrets/` (`backup/backup-include.ts`); the shell sandbox denies `secrets/` (`resolveSandboxSecretDenyPaths`), because a DPAPI blob opens for any process running as the user.

**URL guard** (`utils/url-guard.ts`) — every MCP request, OAuth discovery (RFC 9728 / RFC 8414), registration and token request, and every redirect hop:

- The server URL you typed is trusted as typed — loopback, LAN and plain http included; the same host on any port inherits that trust.
- Any other URL (discovered from metadata or reached by a redirect) must be https unless loopback, and must not point into private, link-local or loopback space when the typed server is public. Cloud metadata addresses (169.254.169.254, fd00:ec2::254, 100.100.100.200, metadata.google.internal) are never reachable through a derived URL.
- Redirects are followed manually and re-validated per hop; https → http is refused; a cross-origin hop drops `Authorization` / cookies / MCP session headers and never re-sends a body.
- Static `headers` from the server config go only to the typed origin, never to an authorization server.
- Name checks resolve DNS once per hop (best effort): they close "public name → private address", not a rebinding race.

Token responses pass `mcp/oauth-token-compat.ts`: a 200 carrying an error becomes a 400, and vendor codes (GitHub `bad_refresh_token`, Slack `token_revoked`, …) map to `invalid_grant` / `invalid_client`, so a dead refresh token triggers re-authorization instead of wedging the server.

**Test connection** — IPC `probeMcpServer { url | json, transport? }` (`mcp/mcp-preflight.ts`, desktop-only: companion clients are refused). Side-effect free (no registration, no tokens, no browser), through the same guard. The report covers reachability, MCP initialize (protocol, server info, capabilities), whether auth is required (401 + `WWW-Authenticate` `resource_metadata` / `scope`), protected-resource metadata (resource, scopes), each authorization server (PKCE S256, DCR, CIMD, refresh tokens, scopes), the registration path a connect would take, and tools with annotations when listable without auth. `status`: `ready` · `needs_auth` (connect will open the browser) · `needs_client_config` · `unreachable` · `blocked` · `error`. The Mac and Tauri add-server panels show it; `json` is parsed with the add-server parser (`McpServerManager.resolveProbeTarget`).

---

## Security

- **Approval.** An MCP tool its connected server declares read-only (`readOnlyHint`, or a host-declared read-only server) runs without a dialog: a server only connects once you configured it or trusted the project's entry. Every other MCP tool call asks in every approval mode, worded from what its server declares (`agent/permission/permission-owed-asks.ts`): a tool declared `destructiveHint` may delete or overwrite, which the question says; one declared `openWorldHint: false` acts only inside its own system, so the approval mode decides and **Always allow** for that tool is offered (stored in `<configDir>/mcp-allowed-tools.json`); any other may be allowed for the rest of the chat. A tool on the always-allow list or allowed by a permission rule (`mcp__<server>__<tool>` in the Claude-style rule syntax; deny > ask > allow; a deny or ask rule still wins over the read-only default) runs unasked. The dialog shows the call's arguments as a read-only form — labels and order from the tool's input schema, never JSON (`presentation/mcp-argument-fields.ts`) — and, once learned, one sentence on what the call does in the app's language: written once per tool, declaration and language by an idle-time model call that sees only what the tool declares (`agent/mcp-tool-sentence-pass.ts`, kept in `<configDir>/mcp-tool-sentences.json`). Plan mode and `explore` sub-agents treat an MCP tool without a read-only declaration as mutating.
- **Stdio servers** are spawned by the host, not inside the shell sandbox (wrapping them breaks Chromium-based servers). Their environment is an allowlist (`mcp/mcp-child-env.ts`: `PATH`, `HOME`, temp and locale variables, `XDG_*`, `NODE_*` except `NODE_OPTIONS`, `MOKUN_*`) plus the server's own `env` — your shell's secrets are not inherited.
- **Remote servers** go through the URL guard and OAuth store described above.
- **Project servers** need trust before they start (see _Project servers need trust_).

---

## Troubleshooting

If an MCP server fails to connect:

1. Check the status on the Connectors page; for a remote server, run **Test connection**
2. Ensure the `command` is available on the GUI app's `PATH` — GUI apps don't inherit the full shell PATH; use absolute paths if needed
3. Verify required environment variables are set in the `env` field (the server does not see your shell's environment)
4. A project server that never starts may still be pending trust
5. Run `mokun mcp status` in the project folder to see the merged config, pending (untrusted) repo servers, validation issues and merge warnings
6. Try toggling the server off and on to force a reconnect
