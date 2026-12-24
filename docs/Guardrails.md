# Guardrails: Rules, Permissions, Checkpoints & Diagnostics

Several layers keep agent runs controllable: **rules** steer behavior before it happens, **permissions and the OS sandbox** decide what may run, **diagnostics** catch breakage the moment it happens, and **checkpoints** undo it after the fact.

---

## Project rules (AGENTS.md)

Mokun follows the cross-tool [AGENTS.md](https://agents.md) convention — the same file Codex, Cursor, Copilot, Aider, Windsurf, and Zed read. Repos that already have **Claude Code, Gemini CLI, Copilot, Windsurf, or Cline** instruction files work without renaming: Mokun treats those files as the same _class_ as `AGENTS.md`.

**Lookup order:**

1. `~/.mokun/AGENTS.md` — global rules for all your projects (skipped for the generic default chat workspace)
2. Chat projects: the project's `instructions` (`.mokun-chat-project.json`), same class as `AGENTS.md`
3. Repo root, first **file** match wins: `AGENTS.override.md` → `AGENTS.md` → `CLAUDE.local.md` → `CLAUDE.md` → `GEMINI.md` → `.cursorrules` → `.windsurfrules` → `.clinerules` → `mokun.md`, then the root-only fallbacks `.github/copilot-instructions.md` → `.claude/CLAUDE.md`
4. **Nested** copies of those same names (up to 4 levels deep, at most 24 listed; `node_modules`, `dist`, `.mokun`, … skipped) are inventoried; Mokun **admits the nearest file** when you first read or edit under that subtree (history notice — it overrides parent rules there). `AGENTS.md` still wins over `CLAUDE.md` in the same folder.
5. Glob-scoped rule folders are **path inventory only** (bodies not inlined): `.cursor/rules/*.mdc`, `.clinerules/*.md`, `.github/instructions/*.md`. Read them on demand when the current files match.

**Behavior:**

- Injected as user-authored, high-priority rules. Root and global rules are part of the Context Epoch baseline at the start of the conversation; nested files arrive as history notices on first touch
- Editing a rules file mid-conversation never rewrites the prompt prefix: on your next message the complete current set arrives once as a "Project instructions updated" notice that supersedes the earlier copy (KV-cache-stable)
- Size-bounded (32 KiB project / 6K chars global / 12K chars nested body / 8K chars chat-project instructions) with visible truncation markers

Rules vs. skills: AGENTS.md (and harness aliases) are always-on and zero-config; [SKILL.md plugins](Skill-System.md) are richer, on-demand packages the model loads from a catalog (or you run via `/`). Use rules for "always do X here", skills for domain playbooks.

---

## Post-edit diagnostics

After every successful workspace write, the tool write plane runs the fastest applicable file-local check and appends any errors **directly to the tool result**. `TOOL_EFFECTS` (`tools/tool-effects.ts`, one `ToolEffectSpec` per tool) is the single source of truth for which tools write files, who records the checkpoint, and how written paths are observed (arguments, result, or shell). Paths are extracted from the same normalized argument object used for execution, so recoverable small-model JSON cannot execute a write while skipping its checkpoint.

| File type                  | Check                                                                                                     |
| -------------------------- | --------------------------------------------------------------------------------------------------------- |
| `.ts` `.tsx` `.mts` `.cts` | TypeScript transpile diagnostics — uses the _project's own_ `typescript` from `node_modules` when present |
| `.js` `.mjs` `.cjs`        | `node --check`                                                                                            |
| `.json`                    | `JSON.parse`                                                                                              |
| `.py`                      | `python3` `ast.parse` syntax check (when python3 exists)                                                  |

When a language server is available for the file (TypeScript, Pyright/Ruff, rust-analyzer, gopls, … — see `lsp/`), its error diagnostics are merged in; warnings are reported but never counted.

The model sees `[DIAGNOSTICS] src/app.ts has errors after this edit: … Fix these now before moving on.` on the very next turn. This matters most for local models, which frequently fail to _decide_ to run a typecheck — the harness checks deterministically; the model only has to fix.

The same plane runs a small **code-repair session** (`diagnostics/code-repair-session.ts`):

- An edit that increases a file's error count can be rolled back to the pre-write content automatically (bounded budget per file; when it is spent, the edit stays and `[REPAIR ROLLBACK OFF]` lists the errors)
- The same diagnostic fingerprint on a file twice adds `[REPAIR STALL]` with a suggestion to change approach

Bounded by design: 4s timeouts, 1.2K-char output cap, 1MB file cap, and checker failures are silent — diagnostics can never break a write.

---

## Checkpoints & restore

Every user message begins a **checkpoint run**: the first write to each file snapshots its pre-image (or records that it didn't exist) under `<data dir>/projects/<project id>/checkpoints/<runId>/` (outside your project, so test runners and linters never see it; runs of an older Mokun in `.mokun/checkpoints/` are still listed and rewound there). Sub-agent writes are covered by the same mechanism. Shell commands are covered too: a ghost snapshot (private git dir — never your index) is taken before a command and what it changed is recorded into the current run.

**Restoring:**

| Method                                                                         | Effect                                                                                                                                                                                                                       |
| ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Chat** — hover a user message → **Restore checkpoint** (confirmation dialog) | Restores workspace files to the state before that message _and_ rewinds the conversation to that point. All newer checkpoints are undone too. IPC `rewindTo`.                                                                |
| **Files Changed → Undo** (one row) — IPC `revertCheckpointFile`                | Undoes one file of a run, keeping the rest of the turn and the conversation. A move or a directory row is undone as a unit.                                                                                                  |
| **Agent** — `workspace_revert` tool                                            | The model can revert its own writes from the _active_ submit only (`last_transaction`, `current_submit`, or `checkpoint`), conflict-checked against current bytes, at most 2 times per run. It cannot reach older snapshots. |

**`revertCheckpointFile` result** (`packages/runtime/src/ipc/protocol.ts`): `{ success, reason?, outcome?: "restored" | "deleted", path?, paths?, remainingFiles? }`. The optional `paths` lists every path the undo touched (both ends of a move, every entry under a directory row); `path` is the undone row itself.

**`rewindTo` result:** `{ success, reason?, filesChanged?, runsUndone?, conversationRewound?, shellRan?, errors?, kept? }`. `errors` lists the files that could not be restored, each with its reason. `kept` lists the files left as they are because you changed them after the agent did; that is not a failure, and the chat names them in a notice of their own (`checkpoint_kept`).

**Properties:**

- Modified files restore byte-exact; files the run _created_ are deleted; restore order is reverse-touch
- Run ordering is strictly monotonic (same-millisecond submits can't reorder the undo stack)
- Deletes and moves are reversible at any size: the object is relocated into the run's trash (or recorded as a move, undone as a unit), never copied; content edits copy the pre-image (up to 256 MB per file)
- Paths are classified by canonical identity (case variants, `/var` ↔ `/private/var` aliases): the workspace root, its ancestors, and the checkpoint store (the project state folder, and the older `.mokun/checkpoints`) are refused as write/delete/move targets under any spelling
- The session working folder is checkpointed like the workspace; other paths outside it are never snapshotted, and a restore refuses any entry that now resolves outside
- A shell command whose changes could not be fully captured flags its run, so restoring it warns about a partial restore; a run whose restore fails is kept for retry
- Runs are per conversation — another chat's runs in the same checkout are never listed or rewound
- Retention: newest 20 runs per conversation; restoring a checkpoint consumes it
- Writes outside an explicit submit (e.g. resumed tasks) auto-open an "(untracked run)" so they remain undoable

Checkpoints complement git — they cover the uncommitted, mid-task state git can't help with.

---

## Permissions

Every tool call passes the permission middleware (`agent/permission-middleware.ts`) after the guard spine. Static risk is two-tier (`low` runs, `medium` asks — `DEFAULT_TOOL_RISK_MAP`); hard denials come from deny rules and plan mode; the shell safety policy asks.

### Approval modes

Per chat, seeded from `permissions.defaultMode` (`permissions/approval-mode.ts`):

| Mode                     | Behavior                                                                                                                                                                                                                                                                                                                       |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `accept-edits` (default) | In-workspace file edits run; shell commands, deletes and git mutations ask unless the OS sandbox or the allowlist covers them                                                                                                                                                                                                  |
| `ask`                    | File edits ask too                                                                                                                                                                                                                                                                                                             |
| `full-auto`              | Medium-risk calls run without a dialog — but a flagged (destructive / secret) shell command, a command outside an active OS sandbox, and `escalate` still ask, as do credential-file reads, consent-bearing config writes and any write outside the workspace (outside reads of ordinary files run); secret writes stay denied |
| `plan`                   | Read and investigate only: every call not declared read-only (`tools/tool-effects-read-only.ts`) is refused until you approve the plan and switch modes                                                                                                                                                                        |

### Permission rules

Rules use the Claude Code syntax — `Bash(npm test:*)`, `Read(...)`, `Edit(src/**)`, `WebFetch(domain:example.com)`, `browser(domain:example.com)`, `mcp__server__tool` — and resolve **deny > ask > allow**. An allow path rule must match both the spelled and the real (symlink-resolved) path, and a call with an undeclared path-like argument matches no allow rule (`permissions/permission-path-match.ts`). A deny/ask path rule judges the paths a call declares, and also a call whose path is a folder above the ruled place (a recursive delete or a move of `.github` under `Edit(.github/workflows/**)`, the workspace itself for a revert with no path); a search or listing whose scope holds a `Read`-denied place runs, and the hits under the denied path are withheld from its result ("N results under denied paths were withheld"), while any other reader of such a folder asks as unverifiable. `Edit`/`Write` rules cover every call that writes files on its own arguments (a collect-mode `web_fetch`, `read_skill_file` with `to`), and a `Bash(git push:*)` deny/ask rule is also applied to the command line the built-in `git` / `gh` frontdoor runs for the call (`tools/git-call-command-lines.ts`); a `Bash` allow rule grants that tool nothing. A shell rule matches per command segment: allow must cover every segment, deny/ask any one. Deny/ask compare every command the line runs as the shell reads it — dequoted (`r\m`, `"r"m`, `$'\x72m'` are `rm`), at every command position (after `!`, `{`, `then`, `do`, a `case` pattern), and inside `bash -c` / `eval` strings, `xargs` and `find -exec`. A line whose commands cannot be known from its text (an open quote, a command name built at run time such as `$cmd`, a glob or brace expansion, or shell code read from a stream like `curl … | sh`) is never passed silently by a deny/ask command rule: it asks instead, in `full-auto` too, and no allow rule covers a line with an open quote. A `domain:` rule matches the host and its subdomains; for `browser` the host is a navigation's destination, else the page open in the pane (never a URL the model puts on a click), and a domain **allow** never covers typing or key presses — those still ask. The permission dialog's "Always on <host>" for a browser action writes exactly such an allow rule into the user's settings (`rememberRule`, accepted only as offered).

| Layer   | File                                                                                                                           |
| ------- | ------------------------------------------------------------------------------------------------------------------------------ |
| managed | macOS `/Library/Application Support/Mokun/`, Windows `%ProgramFiles%\Mokun\`, Linux `/etc/mokun/` — `managed-permissions.json` |
| user    | `<configDir>/permissions.json`                                                                                                 |
| project | `<workspace>/.mokun/permissions.json`                                                                                          |
| local   | `<workspace>/.mokun/permissions.local.json`                                                                                    |
| imports | `~/.claude/settings.json`, `.claude/settings.json`, `.claude/settings.local.json` (permissions only, read-only)                |

Shape: `{ "permissions": { "allow": [], "ask": [], "deny": [], "defaultMode": "accept-edits" } }`. **Allow rules and the default mode are honored only from the user and managed layers** — a cloned repository cannot grant itself access. The same holds for agents: a project or imported agent definition with grants, a script or unattended triggers acts only after you trust it (digest of those powers, stored outside the workspace; see Features › Agents), and an agent's definition folders (project, app-wide, `~/.claude/agents`) are protected write targets. This needs trust for every agent with grants, a script or unattended triggers, whatever its source. Folder triggers are allowed only under the home folder (no hidden folders, `Library`, `AppData`). An allow path rule needs every path of a call to match, and a move's source counts as a delete. A settings `ask` rule forces the dialog even where the sandbox or allowlist would answer. Every MCP tool asks unless always-allowed or allowed by a rule.

**A restriction does not leave with its file.** A reload adds and tightens rules at once but never drops a `deny` or `ask` rule the running app holds. Those of the repository's shared files (`.mokun/permissions.json`, `.claude/settings.json`), which shell commands, `git checkout` and `git pull` can rewrite, are also remembered per project in Mokun's config folder (`project-permission-rules-accepted.json`, not part of a backup; a linked git worktree uses its repository's) and stay in force after a restart. The rule list marks such a rule `kept`, and only removing it in Mokun lifts it (`removePermissionRule` with its layer; a rule its file still carries stays read-only). The user's own file and the `.local` files are not remembered.

**Companion answers once only.** An agent permission asked from the iPhone companion is answered for this time only: `rememberRule` and `rememberPathPrefix` are stripped for the companion tier, and its projection carries no prompt, tools, rule paths or commands. "Always allow" needs the Mac or Tauri client.

### Shell commands

For an unflagged command the dialog is skipped when, in order: the OS sandbox is active, `shellAutoApprove` is on, or every segment matches the prefix allowlist (`allowedCommands`, plus prefixes remembered via **Always** in `<configDir>/shell-allowed-commands.json`). Otherwise the approval mode decides. None of these ever covers a flagged or escalating command.

**Shell safety plane** (`tools/shell-safety-policy.ts`, levels `none` / `destructive` / `secret_exposure` / `secret_write`): destructive patterns (e.g. recursive deletes) and credential-shaped literals get a **visible warning** in the permission dialog and are never auto-allowed or remembered. Stance is ask-with-warning — everyday work like `rm -rf node_modules` must remain answerable. Writing a credential-shaped literal into a file (`secret_write`) is the same kind of ask, every time, never remembered. Under an active OS sandbox two destructive findings raise no dialog: a command whose targets all lie apart from the workspace and from every other folder the chat's shell may write (the sandbox denies the write; paths are compared through their symlinks and without regard to letter case, and a target that holds one of those folders, such as `~/` or a parent folder, is not apart), and a plain `rm` of entries below the workspace root (`tools/shell-workspace-removal.ts`: `rm -rf dist`, `cd app && rm -rf out`). The second is proven from the line's structure and fails closed: literal operands only, the directory followed through literal `cd`s from where the chat's shell starts (its working folder, when it has one), only `cd`, another `rm` or an inspect-only command before it on the line, nothing in the background beside it, never the root itself, a `.git` folder, a glob, a variable, a loop, a subshell or a wrapped `rm` (`sudo`, `xargs`, `find -exec`). What git tracks or would track comes back through the shell snapshot; a git-ignored file deleted this way is gone. Without a sandbox, with `escalate`, on stdin and for every other destructive command (`git reset --hard`, `git clean`, `find -delete`, Docker, SQL) the ask stays.

A bare `docker` / `podman` `rm` is the engine's verb, not the program, and has its own reason (`docker rm -f`, `rm --force`, `rm -rf` and `kill` of a container: forced removal or kill of Docker containers; `image` / `network` / `node` / … `rm` with a force or recursive flag keep the generic recursive/forced-delete reason; `volume rm` its volume reason). The generic delete patterns still run on the rest of that segment, so an `rm` program elsewhere in it (an operand, `=(rm -rf /)`, a substitution) is found. `git`, `npm`, `pnpm`, `yarn`, `bun`, wrappers (`sudo`, `timeout`, `nice`, `xargs`, `find -exec`), path-qualified names and every other spelling are read exactly as before. Compared with the previous classifier nothing lost its flag; two things gained one: `docker kill` (and `container kill`, `podman kill`) and `docker rm --force` / `rm -f` placed after another flag or at the end of the line.

**Containers the chat created itself.** This is the one place a flagged command is lowered. The permission owner keeps a small in-memory ledger per conversation (`permissions/session-owned-resources.ts`, parse in `permissions/owned-resource-commands.ts`; never persisted, never shared across chats, gone when the chat ends). An entry — container, network or volume — is written only when a settled model-started shell task exited 0 and its literal argv was `docker|podman run|create … --name N`, `network create N` or `volume create N` in a plain `&&` chain (no expansion, substitution, wrapper, path-qualified binary, global flag or option outside the parser's closed set; no `--rm`; no step that could move the engine — a `NAME=value` part, `export`/`env`/`alias`/…, `DOCKER_*` / `PODMAN_*` / `CONTAINER_*` text, `docker context`, `-H` / `--context`); never from output or a model-declared field. Entries are tied to the daemon in force (`DOCKER_HOST`, the Docker context name from `DOCKER_CONTEXT` or `config.json`, `CONTAINER_HOST` / `CONNECTION`, the resolved socket paths) and are not offered when it differs. A flagged `docker|podman rm [-f]` / `kill` / `stop` / `network rm` is then judged like an unflagged command (the sandbox, auto-approve, allowlist or approval mode answers as for any other) only when every operand is a literal name in this chat's ledger, the flags are `-f` / `--force`, no step of the chain moves the engine or would itself ask, and the call is neither `escalate` nor forced. `volume rm`, prunes, `compose down -v`, `rm -fv`, any other name and any escalated call ask as before. A successful `rm` / `network rm` drops the entry. Residual risk: a container the user later creates under the same name out of band, after the chat's own one is gone without a successful `docker rm` the ledger saw, is treated as the chat's.

### OS shell sandbox

Agent shell commands and verifiers run inside an OS sandbox by default (`shellOsSandboxMode`: `prefer` — wrap when the helper exists; `require` — fail closed; `off`):

| Platform | Mechanism                                                 |
| -------- | --------------------------------------------------------- |
| macOS    | Seatbelt (`sandbox-exec`) profile                         |
| Linux    | bubblewrap (`bwrap`, unshared network and pid namespaces) |
| Windows  | `@anthropic-ai/sandbox-runtime` (one-time elevated setup) |

- **Filesystem**: `shellSandboxFilesystem` = `workspace-write` (default) or `read-only` project tree (temp/cache stay writable). Unix sockets cross every network fence, so the shell's `/tmp` is a private per-workspace folder, not the host's (macOS: `TMPDIR` plus a socket scope; Linux: bwrap binds `sandboxSocketDirFor` over `/tmp` and masks the host's `/run` — `/var/run` is its alias — with the daemon sockets of Docker, containerd and podman, the system bus and the session bus in `/run/user/<uid>`; only the resolver files, a NixOS system tree and a skill hook's approved package copy come back read-only) — X11, tmux, editor and database sockets stay out of reach, a dev tool's own IPC pipe works. The project agent folders (`.mokun/agents`, `.claude/agents`) are not writable from the shell, so a run cannot rewrite its own grants (`git-protected-paths.ts`; without a sandbox a command naming an agent folder is refused, after quotes, `./`, `..`, `cd` and globs are normalised; the folders are pre-created so bwrap and Windows can bind them; submodule hooks / config, `config.worktree` and gitfile targets are protected too). A workspace that is a linked git worktree also gets the main repository's git dir as a write root, because its index, refs and objects live there (`linkedWorktreeCommonDir`: only when that git dir points back at the workspace and has the `worktrees/<name>` shape, so a shipped `.git` file cannot open another folder); the hooks and config in it stay closed, and the main worktree's files stay out of reach. Credential stores, keychains, browser profiles and IPC tokens are denied on every OS (`tools/shell-sandbox/sandbox-deny-paths.ts`). A folder remembered with **Always allow** stays writable for the file tools but joins the shell's writable roots only when it is not, does not hold and does not lie in a place that runs later outside the sandbox (`resolveDeferredExecutionPaths`: shell startup files, login-started programs such as LaunchAgents and XDG autostart, every directory on the login shell's `PATH`, git's config, and the credential stores — so the home folder, `~/.config` and `~/.local` never qualify); a shell command there asks (`escalate`). The toolchain cache roots are a deliberate exception to "nothing the user later runs is writable": `~/.npm/_npx`, `~/.gradle/wrapper`, `~/.cargo/registry` and Xcode's DerivedData hold code that executes later (an `npx` package, a Gradle distribution, a crate build, a built app). That trade-off is accepted because what lands there is fetched or built for a project whose source the model can already write into the workspace; denying the roots would turn every install and build into an escalate. Version managers' `bin` and shim directories, shell startup files and tool config stay closed.
- **System services (macOS)**: the profile lets the shell look up two Mach services and nothing else: FSEvents, so file watchers of dev servers work, and the user-record lookup behind `getpwuid`, so a process can learn its own account (`id -un`, and git deriving a committer name where none is configured). App launches (`open`), name resolution and the keychain stay behind `escalate`.
- **Network**: offline by default — external hosts are unreachable. On macOS and Linux, package installs reach the exact registry download hosts through a local registry proxy (`tools/shell-sandbox/registry-proxy.ts`); API and upload hosts are not reachable. macOS also admits loopback outbound (`localhost:*`), so a sandboxed command can curl a local dev server, connect to its own test fixture or run its tests against a local database (docker-compose Postgres, Redis, …). Denied are only the SOCKS/Tor proxies (1080, 9050, 9051), the Docker TCP API (2375, 2376) unless `shellSandboxDockerAccess` is on, Mokun's own IPC port and the loopback model servers the settings configure — the session's endpoint, the local providers and every custom slot (`buildOfflineNetworkRules`, `applyEffectiveShellSandbox`, `configuredModelEndpointUrls`); no port number of a product is hard-coded. Seatbelt cannot tell which process listens, so any other local service, HTTP proxies included, stays reachable — the trade-off is stated in the network toggle's settings copy; the IPC auth tokens are denied on every profile. A connect to a denied port fails with `EPERM`, which a sandboxed failure answers with the escalate hint, so the port the user needs ends in a question. Two runtime-side tools stay local by default and ask the user per call beyond it (`permissions/egress-approval.ts`, asked by the permission middleware, approval travels with the call and cannot be set by the model): `shell_task wait_for=url` (any non-local http(s) host; a name is judged by what it resolves to, so a `*.localhost` name that resolves elsewhere is not local and one that resolves to cloud metadata or a link-local address stays closed even when approved — `classifyResolvedHostname`) and `workspace_browser_verify` with `storage_state: "session"` (a non-local page; then only that site's cookies and origin are shared; every verify URL is also refused when its name resolves to a metadata or link-local address). `shellSandboxFullNetwork: true` opens the network for all sandboxed commands. `shellSandboxLocalServers` (default on, macOS) lets sandboxed commands listen on a port so a dev server can run for the browser pane; outbound stays as above. Seatbelt cannot limit listening to loopback, so a server bound to all interfaces is reachable from the LAN, like one the user starts (`buildLocalServerRules`). Linux keeps its private network namespace — a dev server there needs `escalate`. Windows opens loopback as a machine-wide option of the sandbox setup (`installWindowsSandbox`, `allowLoopback`): every local port is then reachable from a sandboxed command, because the WFP fence cannot exclude single ports as Seatbelt does — Mokun's own IPC ports are reachable but unusable, their tokens being read-denied. The session follows the mode the install recorded (`loopbackOpen`, probed at session start in `windows-sandbox.ts`), so a machine set up earlier keeps loopback closed until Settings › Shell commands runs the setup again (one administrator prompt; `OsSandboxStatus.loopbackClosed`), and the model's denial hint names localhost only while it is closed.
- **Escalation**: the model may retry a command with `escalate: true` — it then runs unsandboxed after an explicit approval. An escalated foreground command whose programs the sandbox has not stopped in this chat runs inside the sandbox once first, without a question (`downgradedEscalation`): either it needed no escalation, or its denial tells the next ask what it is about. The result says that it ran inside; a second escalate of that program asks. The approval can be kept for the chat, in memory only (`permissions/session-shell-grants.ts`): for the exact command, word for word, or for the operation it is when the reviewed table lists it (`tools/shell-escalation-operations.ts`: `git fetch`, `git pull`, `gh` views of this repository, `docker ps|images|stats|port|version|info`, the `docker compose` lifecycle). An operation grant also covers other wordings of that operation, as long as every option and operand is one the table names; the line may first `cd` into a folder of the workspace (links followed) and pipe into `tail`, `head`, `grep <pattern>`, `wc`, `sort`, `uniq` without a file operand; the dialog marks the grant with a trailing `…`. Whatever sends, installs, runs an image or a shell with options of its own, deletes volumes, reaches another repository or container, and the project's test and build runners (their option lists were written for the sandbox) are not operations, and a flagged command always asks. When the sandbox stopped a program at a credential file (`.env`) or a host, the escalate ask of that program — in any wording, not only the denied line — offers a narrower answer first: always open exactly that file or host for the project and keep the sandbox on (`SessionShellGrants.pending`); the dialog states what each answer opens, and a later escalation of the chat runs inside the widened sandbox once per command without a question (a second escalate of it asks). The answer is kept per project in Mokun's own config folder (`sandbox-grants.json`, `permissions/project-sandbox-grants.ts`), never in the workspace, and the project's later chats start widened by it; an entry opens only while it is still a credential file inside the project or a plain host name. Incognito chats keep nothing. `shellSandboxDockerAccess` (default off, macOS and Linux) is the standing opt-in instead: sandboxed `docker`/`docker compose` reach the daemon socket and read `~/.docker/config.json` without escalating (Linux: the daemon socket it resolves is bound back into the masked `/run` and the registry login is readable) — the socket is the exact path `DOCKER_HOST`, the active Docker context or `/var/run/docker.sock` resolves to (Docker Desktop, OrbStack, Colima, Rancher Desktop; `docker-socket.ts`), never another socket; it is daemon-level power, so it is granted once by the user like full network, never by default.

**Permission outcomes:**

| Message                              | Meaning                                                                                                               |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| `[permission denied by user]`        | You clicked Deny                                                                                                      |
| `[permission denied: superseded]`    | A newer tool needed approval; the prior request was auto-cancelled — retry if still needed                            |
| `[permission denied: run cancelled]` | You stopped the run while a dialog was open                                                                           |
| `[plan mode] …`                      | The call changes the workspace while the chat is in plan mode                                                         |
| `[dry run] …`                        | An agent preview (German UI "Simulation"): a call outside the side-effect-free list was listed as "would do", not run |

The approval dialog has **no auto-timeout** — it waits until you allow, deny, or cancel the run. If saving an **Always** rule fails, the Mac app still allows the current command once and shows a toast.

File writes are additionally validated against the workspace sandbox (`tools/workspace-write/guards.ts`, `resolveArtifactPath`); web fetches are SSRF-guarded.

### Git control files

`.git/config`, `.git/hooks/*`, `info/attributes` and the per-worktree config name programs git runs later (hooks, `filter.*`, `core.sshCommand`, `credential.helper`, `gpg.program`, diff and merge drivers, `include.path`). The OS sandbox keeps hooks and config of every repository it finds at spawn closed to the shell (`shell-sandbox/git-protected-paths.ts`); what it cannot cover — a repository created during a run, `info/attributes`, an escalated command, a file tool, the gaps of bwrap and Windows — is caught by a second layer. Mokun keeps a content fingerprint of the control files per repository (the **git control fingerprint**, `tools/git-control-fingerprint.ts`): the first look at a repository is accepted as yours, and every later comparison happens lazily when the host is about to run git, so a foreground command, a background task or a file tool are all covered.

- **The git tool** (`git`) asks before it runs while the files differ from the accepted fingerprint: a forced dialog (no rule, auto-approval or approval mode answers it) that names what changed (`+ hooks/pre-commit`, `~ config`). Approve accepts the new state and runs the call; deny refuses it. A run with nobody to ask refuses (`needs user approval`) — the handler enforces this itself, not only the dialog.
- **Inspect calls** (status strip, diff view, scans) never prompt; while the files differ they switch off every filter driver the config defines, so `git status` cannot run one.
- What the git tool's own call wrote is accepted only as config bookkeeping (a branch's upstream, a remote added); a hook, attribute file, include or any other config key that changed while the call ran stays a difference and is asked about on the next call.
- **Config writes from the shell stay denied.** `git config user.name` fails in the sandbox, and `git branch -u`, `git switch <remote branch>` and `git checkout -b x origin/y` finish, print "set up to track" and record no upstream. The denial says so (`shell-sandbox/denial-signatures.ts`): the rest of the command was not held back, and the missing entry needs that one command again with `escalate`. A route that ran such lines on the host without a question was built and removed: every review found another way to aim the host's write (a hook of a repository created in the run, `commondir`, a symlinked `.git` or config, a branch entry that redirects the next pull).
- The accepted fingerprint survives a runtime restart (`tools/git-control-store.ts`, in Mokun's config dir, which the shell sandbox cannot write), so a hook planted while Mokun was closed is compared, not accepted at first sight. It covers config files git read for the repository wherever they live (the user's global and system files excluded) and the config, hooks and attributes of submodule git dirs.
- A change you make yourself while a chat is running looks the same as the agent's and is asked about once. Scripts a hook or filter merely invokes are ordinary workspace files and are not covered.

---

## Hooks

User-defined commands can run at lifecycle events: `SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `PostToolUseFailure`, `PostToolBatch`, `Stop`, `SubagentStop`, `PreCompact`, `Notification`, `SessionEnd`. `PreToolUse` runs first in the guard spine, so a rewritten input still meets every guard.

| Layer   | File                                                                   |
| ------- | ---------------------------------------------------------------------- |
| managed | `/Library/Application Support/Mokun/managed-hooks.json`                |
| user    | `<configDir>/hooks.json`                                               |
| project | `<workspace>/.mokun/hooks.json`                                        |
| imports | Claude settings and plugin hooks, read-only, behind a separate consent |

Project hooks run unsandboxed with your environment, and the file lives in the repository — so being in the workspace is never consent. Consent is stored outside the workspace (`<configDir>/project-hooks-trust.json`) and **pinned to a hash of the config and of every workspace script its commands run**; any edit needs consent again. Only managed and user hooks may answer `allow`.

---

## Supply-chain guardrails

The harness imposes no dependency convention (pins, virtual environments, lockfile rules) on the user's project; the OS sandbox is the boundary for what an install may write. One shell-time rule exists, and only when the user turns it on:

| Policy                        | Behavior                                                                     |
| ----------------------------- | ---------------------------------------------------------------------------- |
| **npmIgnoreScripts** (opt-in) | `npm ci` / `npm install` without `--ignore-scripts` when enabled in settings |

When a manifest changes, verification runs the package security check (lockfile, suspicious lifecycle scripts, typosquat hints) and diffs lifecycle scripts against the record in Mokun's project state (outside the workspace, so neither a file tool nor the sandboxed shell can reset it). A new or changed script is reported once and then recorded as known. A missing lockfile and a dependency name that resembles a known squat are warnings; an unparsable manifest, a suspicious lifecycle script and a changed lifecycle script fail the check.

Full reference: [Verification Harness](Verification-Harness.md#supply-chain--shell-guardrails)
