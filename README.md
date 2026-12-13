<p align="center">
  <img src="logo/mokun_logo.png" alt="Mokun" width="140" />
</p>

<h1 align="center">Mokun</h1>

<p align="center">
  <strong>A local-first AI agent for code, chat and design.</strong><br />
  Your models, your machine, your files — with a harness that checks its own work.
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#three-modes">Modes</a> ·
  <a href="#why-mokun">Why Mokun</a> ·
  <a href="docs/Home.md">Docs</a> ·
  <a href="#trust-model">Trust model</a>
</p>

<p align="center">
  <img src="docs/images/code-light.png" alt="Mokun in Code mode: the agent fixes a flaky test, with the file explorer on the right" width="860" />
</p>

Mokun is an agent harness built for **local language models** — LM Studio, Ollama, llama.cpp or any OpenAI-compatible server — and works just as well with Anthropic, Gemini and other hosted providers. A Node runtime does the work; a native macOS app, a Linux/Windows client, an iPhone companion or the command line is the face.

> Screenshots in this README are rendered from the Tauri client with invented placeholder data.

## Three modes

### Code

Open a folder and hand the agent a task. One autonomous agent reads, edits, runs commands, uses git and language servers, and has to **prove** it is done: compile and affected tests run before it may say so. Every message is a checkpoint you can rewind to.

### Chat

No repository needed. Research with cited sources, write documents, analyse data, build dashboards, whiteboards, Word / Excel / PowerPoint / PDF files and interactive HTML artifacts. Chat projects keep instructions, documents and a library of results together.

<p align="center">
  <img src="docs/images/chat-light.png" alt="Mokun in Chat mode: a researched comparison table with cited sources" width="860" />
</p>

### Design

Describe what you want — a pitch deck, a mobile app flow, a landing page, a dashboard, a wireframe, an animation — and watch it take shape beside the chat. Start from a template or a design system (import one from a website, a GitHub folder or a Figma file), tweak and comment on elements, export to PDF, PNG, HTML, PowerPoint or video, or hand the result to Code mode to build it for real.

<p align="center">
  <img src="docs/images/design-light.png" alt="Mokun in Design mode: pick what to make, or open one of your designs" width="860" />
</p>

<details>
<summary>Dark theme and more Design screens</summary>
<br />
<p align="center">
  <img src="docs/images/design-gallery-light.png" alt="Your designs as a gallery with live covers" width="420" />
  <img src="docs/images/design-systems-light.png" alt="The design-system library" width="420" />
</p>
<p align="center">
  <img src="docs/images/code-dark.png" alt="Code mode, dark theme" width="420" />
  <img src="docs/images/chat-dark.png" alt="Chat mode, dark theme" width="420" />
</p>
<p align="center">
  <img src="docs/images/design-dark.png" alt="Design mode, dark theme" width="420" />
</p>
</details>

## Why Mokun

- **Built for small local models.** Prompts are byte-stable and history is append-only, so a local server reuses its KV cache instead of re-reading the whole conversation every turn. Strictness (grammar, scaffolding, steering) adapts to the live model and server — the same loop serves a 3B-active MoE and a frontier model.
- **Evidence over self-report.** Post-write diagnostics, compile and related tests before "done", a regression ledger, and checkpoints with per-message restore.
- **Sandboxed by default.** Shell commands run in an OS sandbox (Seatbelt, bubblewrap, Windows sandbox), offline, with package registries reachable only through an allowlisted proxy. Secret paths are always denied.
- **You stay in control.** Approval modes from `ask` to `full-auto`, Claude Code-style permission rules, hooks, and nothing leaves your machine unless you turn a cloud provider, web tool or MCP server on.
- **Memory that stays yours.** Hybrid keyword + on-device embedding search, project knowledge over your documents.
- **Open and extensible.** MCP client _and_ server, `SKILL.md` skills, Claude Code plugins, `AGENTS.md` / `CLAUDE.md` project rules, sub-agents, headless mode for CI.

Details: [Feature catalog](docs/Features.md) · [Local-LLM optimizations](docs/Local-LLM-Optimizations.md) · [Agent loop](docs/Agent-Loop.md) · [Verification harness](docs/Verification-Harness.md).

## What's inside

**Models** — LM Studio (default), Ollama, OpenAI, Azure OpenAI, Anthropic and Gemini (native clients), OpenRouter, DeepSeek, Mistral, xAI, Groq, Together, Fireworks, a ChatGPT plan sign-in (no API key) and any OpenAI-compatible endpoint. Context windows and capabilities are discovered from the live server; several chats run in parallel and switching never cancels a run.

**Code**

- Edits that stay anchored (line anchors, symbol replace / rename via tree-sitter), LSP navigation for TypeScript, Python, Rust and Go, structural search, and one `git` tool including worktrees and PR review.
- Diagnostics after every write; a write that makes them worse is rolled back. Browser checks with Playwright, project-wide verify (typecheck, lint, tests, package audit) and a regression ledger replayed before "done".
- Supply-chain reporting: lockfile hygiene, lifecycle-script and typosquat scans; optional `npmIgnoreScripts` install rule.
- Workplan with evidence-based acceptance, background shell tasks, a terminal drawer, and opt-in sub-agents that work in their own git worktree.

**Knowledge and research**

- Deep research with claim-to-source evidence, web search and page reading (including JS rendering), downloads and page monitors.
- Project knowledge over your documents, scans, code and email (OCR included), offline version-pinned framework docs (DocSync) and memory.

**Chat output**

- HTML artifacts: dashboards, planners, trackers and whiteboards; inline widgets (tables, cards, checklists, charts) rendered natively in the conversation.
- Word, Excel, PowerPoint and PDF files, including surgical edits to existing ones, and data analysis on a bundled Python (pandas, numpy) with one chart spec for dashboards, Office and slides.
- Slash commands such as `/dashboard`, `/research`, `/compare`, `/debug`, `/review`, `/verify` and `/goal`, plus your own command files, skills and MCP prompts.

**Around it**

- Hooks (`PreToolUse`, `PostToolUse`, `Stop`, …), Claude Code hooks and plugins importable, shareable `.mokun-setup` bundles.
- Voice dictation and read-aloud (Mac), zip backup and restore of all app data (no cloud sync), per-session traces with `mokun replay` and optional OpenTelemetry export.

The complete list lives in the [Feature catalog](docs/Features.md).

## Platforms

| Client               | Status                                                                                      |
| -------------------- | ------------------------------------------------------------------------------------------- |
| **macOS app**        | The primary client. SwiftUI, macOS Tahoe 26+, Apple Silicon. Build from source for now.     |
| **Linux / Windows**  | [`apps/tauri-gui`](apps/tauri-gui/PROJECT_MAP.md) — React + Tauri. **Internal alpha.**      |
| **iPhone Companion** | Phone client for a Mac (or Windows / Linux) runtime — [setup](docs/ios-companion-setup.md). |
| **CLI / headless**   | `mokun exec` for scripts and CI, `mokun mcp` to expose Mokun to other agents.               |

There is no signed or notarized release yet; a manual CI workflow produces an unsigned `.app.zip`.

## Quick start

You need **macOS Tahoe 26+ on Apple Silicon** with Xcode 26, **Node.js 26** (see [`.nvmrc`](.nvmrc)) and a model server such as [LM Studio](https://lmstudio.ai) listening on `http://localhost:1234/v1`.

```bash
brew install ripgrep ast-grep      # bundled into the app
git clone https://github.com/mokun-app/mokun.git
cd mokun
npm install
./scripts/bundle-runtime.sh
open packages/swift-gui/Mokun.xcodeproj    # then Cmd+R
```

On Linux or Windows, run the Tauri client instead: `npm run tauri:native:dev` (needs a Rust toolchain — see [Development](docs/Development.md)).

**First run:** load a chat model in LM Studio → confirm provider and model in Settings (Cmd+,) → open a folder you are happy to let the agent edit and ask it to _"summarize the README"_ → keep the default `accept-edits` approval mode and the shell sandbox on until you trust the setup.

## Headless

```bash
mokun exec --output-format json --permission-mode accept-edits \
  --allowed-tools "Bash(npm test:*)" "fix the failing test"
```

Same runtime as the app — settings, provider, MCP, skills, hooks, checkpoints. Exit codes: `0` completed, `1` stopped by the harness, `2` error. Nobody can answer a permission prompt in headless mode, so asks are refused unless you pass `--dangerously-skip-sandbox`. More: `mokun doctor`, `mokun models …`, `mokun docs …` and `mokun replay`.

## Configuration

Settings live in the app (Cmd+,); app-wide values in `~/Library/Application Support/mokun/provider-settings.json`, per-project values in `.mokun/settings.json`, API keys in the OS keychain.

| Setting                   | Default                       | What it does                                   |
| ------------------------- | ----------------------------- | ---------------------------------------------- |
| `provider`                | none (choose one in Settings) | Which model server to talk to                  |
| `autoDetectContextLength` | `true`                        | Use the live server's context window           |
| `shellOsSandboxMode`      | `prefer`                      | OS shell sandbox: `off` / `prefer` / `require` |
| `writeReviewMode`         | `off`                         | Review writes: `off` / `risky` / `all`         |
| `subAgentsEnabled`        | `false`                       | Let the code agent spawn sub-agents            |
| `searchBackend`           | `duckduckgo`                  | `brave` or `searxng` instead                   |

Permission rules live in `.mokun/permissions.json` and the user / managed layers; allow rules from a cloned repository are ignored, so a repo cannot grant itself access. Everything else: [GUI Guide](docs/GUI-Guide.md), [Guardrails](docs/Guardrails.md).

## Repository layout

```
packages/runtime        Agent loop, tools, providers, memory, MCP, IPC — all business logic
packages/cli            `mokun` CLI, GUI server, headless exec, MCP server host
packages/core           Shared config, paths, utilities
packages/swift-gui      macOS app (SwiftUI)
packages/ios-gui        iPhone Companion
packages/MokunGUIKit    Shared Swift presentation helpers
packages/platform-helper  Native macOS helper (OCR, PDF, transcription)
apps/tauri-gui          Linux / Windows client (React + Tauri)
contracts/  scripts/  docs/
```

Clients are presentation and API client only; the runtime binds an HTTP + WebSocket server to `127.0.0.1` on a random port with a per-launch token. See [Architecture](docs/Architecture.md).

## Contributing

```bash
npm run check    # lint + format + typecheck + tests
```

Read [AGENTS.md](AGENTS.md) (design rules, planes and owners) and [CONTRIBUTING.md](CONTRIBUTING.md) first; [Development](docs/Development.md) covers building and releasing. To regenerate the screenshots above: `npm run tauri:dev`, then `node apps/tauri-gui/scripts/readme-screenshots.mjs`.

## Documentation

[Docs home](docs/Home.md) · [Feature catalog](docs/Features.md) · [Architecture](docs/Architecture.md) · [Agent loop](docs/Agent-Loop.md) · [Knowledge systems](docs/Knowledge-Systems.md) · [Guardrails](docs/Guardrails.md) · [Verification harness](docs/Verification-Harness.md) · [GUI guide](docs/GUI-Guide.md) · [MCP](docs/MCP-Integration.md) · [Mokun as MCP server](docs/Mokun-MCP-Server.md) · [Skills](docs/Skill-System.md) · [Web engines](docs/Web-Engines.md)

## Known limits

- The Mac app needs macOS Tahoe 26+ on Apple Silicon; the Linux / Windows client is an internal alpha with unsigned installers and not every Mac feature.
- Small local models still lean on the harness — expect scaffolding, constrained tool modes and the occasional recovery.
- Network is opt-in: web tools, MCP servers, cloud providers and the iPhone Companion widen the attack surface once enabled. On first web use Mokun downloads the donsetch page-rendering tool (about 14 MB) from its author's GitHub release, checks it against a pinned SHA-256 and keeps it in its own folder; without it, pages are read with the built-in reader.

## Trust model

**You are the trust boundary.** Mokun reads and edits files in the workspace you open (in chat: its own chat folder plus folders you grant), runs shell commands and reaches the network where you allow it. Treat it like a capable local coworker with a keyboard.

| Concern          | Default                                                                                | Opt-in expansion                                                    |
| ---------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| GUI ↔ runtime    | `127.0.0.1`, random port, per-launch token                                             | —                                                                   |
| Shell            | OS sandbox, workspace-write, offline; destructive or secret-reading commands ask first | Full network, per-command `escalate` (always asks), `full-auto`     |
| File writes      | Sandboxed to the workspace / chat folder and checkpointed                              | Granted folders, `writeReviewMode`                                  |
| Permission rules | Allow rules only from user / managed layers; deny > ask > allow                        | Projects can add `ask` / `deny`                                     |
| Cloud and web    | Local provider; web tools on demand                                                    | Cloud providers, MCP servers, search backends                       |
| iPhone Companion | Off; when on, `127.0.0.1:8790` with its own token                                      | "Allow connections from other devices" — keep it on LAN / Tailscale |

Details: [Architecture — Security model](docs/Architecture.md#security-model), [Guardrails](docs/Guardrails.md). Found a way around these boundaries? Please report it privately — see [SECURITY.md](SECURITY.md).

## License

[Apache-2.0](LICENSE). Third-party components and bundled models are inventoried in [docs/License-Inventory.md](docs/License-Inventory.md), including the **donsetch** fetch engine (AGPL-3.0, not shipped: downloaded from its upstream GitHub release on first use and run as a separate process).
