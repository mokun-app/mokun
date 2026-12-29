<p align="center">
  <img src="marketing/mokun_website/assets/img/hand/app-icon.svg" alt="Mokun: a coffee cup with a >_ face" width="128" />
</p>

<h1 align="center">Mokun</h1>

<p align="center">
  <strong>An open-source AI agent for local models.</strong><br />
  Chat, code and design on your own computer, with your files, Office documents, a browser and memory. Runs a model itself, or works with the one in LM Studio, Ollama, llama.cpp, vLLM or MLX, or with any frontier model: Claude, GPT, Gemini and more, from almost any provider.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-eba06a" alt="License: Apache-2.0" /></a>
  <a href="https://github.com/mokun-app/mokun/actions/workflows/ci.yml"><img src="https://github.com/mokun-app/mokun/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <img src="https://img.shields.io/badge/macOS%2026-Windows%20·%20Linux%20·%20iPhone-1f1410" alt="macOS 26, Windows, Linux, iPhone" />
  <a href="https://mokun.app"><img src="https://img.shields.io/badge/web-mokun.app-eba06a" alt="mokun.app" /></a>
</p>

<p align="center">
  <a href="https://github.com/mokun-app/mokun/releases/latest"><strong>Download</strong></a> ·
  <a href="#what-it-does">What it does</a> ·
  <a href="#built-for-local-models">Local models</a> ·
  <a href="#where-it-runs">Where it runs</a> ·
  <a href="#build-from-source">Build</a> ·
  <a href="#trust-model">Trust model</a> ·
  <a href="docs/Home.md">Docs</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/chat-dark.webp" />
    <img src="docs/images/chat-light.webp" alt="Mokun in Chat mode, running a local Qwen model: it compares three laptop quotes in a table, recommends one and lists the two documents it wrote" width="900" />
  </picture>
  <br />
  <sub>Every screen in this README is the real app. The people, files and numbers in them are made up.</sub>
</p>

Mokun is a free, open-source AI agent that runs on your own computer. Hand it a job the way you would ask a colleague — sort a receipts folder, compare three quotes, fix a bug, make ten slides — and you get a file you can use, not a chat to copy from. A Node runtime does the work; a native macOS app, a Windows / Linux app or your terminal is the way in. A [Chrome extension](https://chromewebstore.google.com/detail/mokun/khnpkbmlkeehkgmfbpclkmdommbjkpnn) lets it work in your own browser tabs, and an iPhone app is on its way to the App Store.

It gets real work out of a model on your own machine — run by Mokun itself, or by LM Studio, Ollama, llama.cpp, vLLM, Splash, oMLX or any other OpenAI-compatible server — and works just as well with Anthropic, OpenAI, Gemini, a ChatGPT plan or 20-odd other providers. No account, no analytics.

## What it does

Switch modes at the top of the window. All of them read your files, use the same models and end a job the same way: with a check.

### Chat — for the week's paperwork

It reads PDFs, Word and Excel files, scans, photos and web pages, and writes Word, Excel, PowerPoint and PDF files — or edits the ones you already have, in place. Research comes with its sources, data analysis runs on a bundled Python, and dashboards, trackers, whiteboards and interactive pages open beside the chat. Projects keep instructions, documents and results for one job together; the Library keeps what you made.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/files-dark.webp" />
    <img src="docs/images/files-light.webp" alt="Mokun sorting 52 receipt files into five tax categories with counts and totals, naming the five files that need a person" width="900" />
  </picture>
</p>

### Code — for a codebase you care about

Open a folder and hand it a task. It reads the project, runs commands in an OS sandbox, edits files, uses git and language servers, and has to **prove** it is done: diagnostics after every write, then compile and the affected tests — or a click-through in its own browser — before it may say so, and it tells you what it ran. Every message is a checkpoint: undo one file, or go back to any point in the chat.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/code-dark.webp" />
    <img src="docs/images/code-light.webp" alt="Mokun in Code mode: the cause of a checkout bug on older iPhones, the three changed files, the new code and the two checks it ran" width="900" />
  </picture>
</p>

Rather stay in the terminal? Type `mokun` in the project folder. It is the same agent with the same models, chats and settings, and the app can have the project open at the same time.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/terminal-dark.webp" />
    <img src="docs/images/terminal-light.webp" alt="Mokun in a terminal: it finds why vouchers are one cent off, edits two files, runs npm test and explains the fix" width="900" />
  </picture>
</p>

### Design — for things people look at

Slides, a mobile app flow, a landing page, a dashboard, a wireframe, an animation, a résumé or an HTML email. Start from one of the bundled templates or from your own design system (imported from a website, a GitHub folder, a Figma file or a PowerPoint template), watch it take shape beside the chat, and change it by pointing at it. Export to PDF, PNG, HTML, PowerPoint or video, or hand it to Code mode to build it for real.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/design-dark.webp" />
    <img src="docs/images/design-light.webp" alt="Design mode: the formats it can make, and a gallery of earlier designs with live covers — a pitch deck, app onboarding, a landing page, wireframes and a shop dashboard" width="900" />
  </picture>
</p>

### Automations — for the jobs that come back every week

Write a job once. It runs on a schedule, when a file lands in a folder, or when you type its `@name` in any chat — with a model, or as a plain script with no AI at all. Before the first real run, a dry run shows what it would change.

<p align="center">
  <img src="marketing/mokun_website/assets/img/shots/automation-light.webp" alt="An automation called Monday orders, set for Mondays at 8:00 AM, with its instructions and a dry run" width="720" />
</p>

Big jobs split into helpers that run side by side — each with a coffee name and its own cup and, in a git project, its own worktree.

## Built for local models

A model on your own machine is free, private and works offline. Mokun is made to get real work out of it:

- **It runs models itself.** No other app needed: Mokun suggests a model that suits your computer, downloads it from Hugging Face and runs it with the bundled llama.cpp. You see the memory it takes before you download, and your own model folders work too.
- **It finds your local server.** LM Studio, Ollama, llama.cpp, vLLM, Splash, Basalt, NInfer, Jan, KoboldCpp, text-generation-webui and GPT4All are picked up on their own; context window and capabilities are read from the live server.
- **It doesn't make the model read twice.** The start of every request stays byte-for-byte the same and history is append-only, so the server reuses its KV cache instead of re-reading the whole conversation each turn.
- **It knows what it is talking to.** Grammar, scaffolding and how closely it steers adapt to the live model and server — the same loop serves a 3B-active MoE and a frontier model.
- **Its own small models come with it.** Search over your documents, OCR, dictation and read-aloud run on small models bundled with the app.

And with any other model: sign in with your **ChatGPT plan** (no API key), use a key for any of 28 provider types — Mokun's own engine, LM Studio, Ollama, llama.cpp, Anthropic, OpenAI, Azure OpenAI, Google Gemini, OpenRouter, DeepSeek, Mistral, xAI, Groq, Together, Fireworks, Cerebras, SambaNova, DeepInfra, Novita, Nebius, Moonshot, Z.AI, Alibaba Model Studio, MiniMax, Eden AI, OpenCode Go — or point it at any OpenAI-compatible endpoint. Switch the model per chat; several chats run in parallel and switching never cancels a run.

Details: [Local-LLM optimizations](docs/Local-LLM-Optimizations.md) · [Model identity and capabilities](docs/Model-Identity-Capability-Plane.md) · [Agent loop](docs/Agent-Loop.md) · [Verification harness](docs/Verification-Harness.md)

## What's inside

**Code**

- Edits that stay anchored (line anchors, symbol replace and rename via tree-sitter), LSP navigation for TypeScript / JavaScript, Python, Rust and Go, structural search, and one `git` tool including worktrees and PR review.
- Post-write diagnostics — a write that makes them worse is rolled back — browser checks with Playwright, project-wide verify (typecheck, lint, tests, package audit) and a regression ledger replayed before "done".
- Supply-chain checks: lockfile hygiene, lifecycle-script and typosquat scans, an optional `npmIgnoreScripts` install rule.
- A workplan with evidence-based acceptance, background shell tasks and a real terminal.

**Knowledge and research**

- Deep research with claim-to-source evidence, web search, page reading with JavaScript rendering, downloads and page monitors.
- A built-in browser pane, and the Chrome extension for your own signed-in tabs.
- Project knowledge over your documents, scans, code and email (OCR included), offline version-pinned framework docs (DocSync) and memory with hybrid keyword + on-device embedding search.

**Around it**

- MCP client with a built-in connector catalog, and an MCP server so other agents can hand Mokun work.
- `SKILL.md` skills, Claude Code plugins and hooks as they are, hooks around every tool (`PreToolUse`, `PostToolUse`, `UserPromptSubmit`, `Stop`, …), and your `AGENTS.md` / `CLAUDE.md` project rules.
- Slash commands such as `/research`, `/compare`, `/dashboard`, `/review`, `/debug`, `/verify`, `/goal` and `/compact`, plus your own command files.
- Dictation, read-aloud and hands-free talk mode on every desktop client and the iPhone.
- Import your history from ChatGPT, Claude, LibreChat, Open WebUI or an LM Studio folder, with undo.
- Zip backup and restore of all app data, shareable `.mokun-setup` bundles, per-session traces with `mokun replay` and optional OpenTelemetry export.
- English, German, Spanish, French, Chinese and Japanese.

The complete list lives in the [feature catalog](docs/Features.md).

## Where it runs

The work always runs on your computer. These are the ways in:

| Client               | What it is                                                                                                                                                                                                                              |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **macOS**            | The native SwiftUI app — the reference client. macOS 26 (Tahoe) on Apple silicon.                                                                                                                                                       |
| **Windows / Linux**  | [`apps/tauri-gui`](apps/tauri-gui/PROJECT_MAP.md), React + Tauri, x64 and ARM. Windows gets an installer that updates in place, Linux a `.deb` or `.rpm`. It follows the Mac app; a few features arrive there later.                    |
| **iPhone**           | A companion for your computer's runtime, paired by QR code: type, dictate or talk on the way. iOS 26 — [setup](docs/ios-companion-setup.md).                                                                                            |
| **Chrome extension** | Hands Mokun only the tabs you pick, signed in as you, in Chrome, Edge or Brave — [Chrome Web Store](https://chromewebstore.google.com/detail/mokun/khnpkbmlkeehkgmfbpclkmdommbjkpnn), [how it works](apps/browser-extension/design.md). |
| **Terminal**         | `mokun` opens Code mode in the current folder, on macOS, Windows and Linux — [how it works](docs/GUI-Guide.md#in-the-terminal).                                                                                                         |
| **CLI**              | `mokun exec` for scripts and CI, `mokun mcp` to expose Mokun to other agents.                                                                                                                                                           |

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/windows-dark.webp" />
    <img src="docs/images/windows-light.webp" alt="Mokun on Windows" width="440" />
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/linux-dark.webp" />
    <img src="docs/images/linux-light.webp" alt="Mokun on Linux" width="440" />
  </picture>
</p>
<p align="center">
  <img src="marketing/mokun_website/assets/img/shots/phone-chat-dark.webp" alt="The iPhone app with a drafted email to the parents of class 4b" width="200" />
  &nbsp;&nbsp;
  <img src="marketing/mokun_website/assets/img/shots/extension-light.webp" alt="The Chrome extension asking which tabs Mokun may use" width="480" />
</p>

**[Download the latest release](https://github.com/mokun-app/mokun/releases/latest)** — a signed and notarized disk image for the Mac, an installer for Windows x64 and ARM, and `.deb` and `.rpm` packages for Linux x64 and ARM. The Mac and Windows apps update themselves. Or pick the right file on [mokun.app](https://mokun.app). The browser extension comes from the [Chrome Web Store](https://chromewebstore.google.com/detail/mokun/khnpkbmlkeehkgmfbpclkmdommbjkpnn) and needs Mokun 1.0.1 or newer.

## Build from source

You need **macOS 26 on Apple silicon** with Xcode 26, **Node.js 26** (exact version in [`.nvmrc`](.nvmrc)) and a model — for example [LM Studio](https://lmstudio.ai) serving on `http://localhost:1234/v1`, or a cloud provider key.

```bash
brew install ripgrep ast-grep      # bundled into the app
git clone https://github.com/mokun-app/mokun.git
cd mokun
npm install
./scripts/bundle-runtime.sh
open packages/swift-gui/Mokun.xcodeproj    # then ⌘R
```

On Linux or Windows, run the Tauri client instead: `npm run tauri:native:dev` (needs a Rust toolchain). Installers, the iPhone app and the extension: [Development](docs/Development.md).

**First run:** the welcome flow picks your provider and model → open a folder you are happy to let the agent edit and ask it to _"summarize the README"_ → keep the default `accept-edits` approval mode and the shell sandbox on until you trust the setup.

## In the terminal

```bash
mokun                       # work in this folder
mokun -c                    # continue its last chat
mokun -m <model> <folder>   # another model, another folder
mokun -p "what does this project do?"   # answer once and exit
```

The command comes with the app on Windows and Linux; on a Mac, turn it on in Settings › General. Before an edit in _Ask_ mode you see the lines that will change. `ctrl+p` lists every command, `shift+tab` changes the approval mode, and the colors follow your terminal's theme.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/terminal-home-dark.webp" />
    <img src="docs/images/terminal-home-light.webp" alt="The start screen of Mokun in the terminal, with the prompt in the middle" width="440" />
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/terminal-ask-dark.webp" />
    <img src="docs/images/terminal-ask-light.webp" alt="Mokun asks before an edit and shows the lines it will change" width="440" />
  </picture>
</p>

## Headless and MCP

```bash
mokun exec --output-format json --permission-mode accept-edits \
  --allowed-tools "Bash(npm test:*)" "fix the failing test"
mokun mcp      # serve Mokun to other agents over stdio
```

Same runtime as the app — settings, provider, MCP, skills, hooks, checkpoints. Output formats `text`, `json`, `stream-json`; `--resume` / `--continue` pick up a session, `-m` picks the model for that chat (the app default stays), and piped text goes along with the task (`git diff | mokun -p "review this"`). Exit codes: `0` completed, `1` stopped by the harness, `2` error. Nobody can answer a permission prompt in headless mode, so asks are refused unless you pass `--dangerously-skip-sandbox`; a completed run still exits `0` and names each refusal on stderr (`permission_denials` in JSON). Also: `mokun agent list|run` for automations, `mokun models …`, `mokun docs …`, `mokun replay`, `mokun session export`. See [Mokun as MCP server](docs/Mokun-MCP-Server.md).

## Configuration

Settings live in the app (⌘,): app-wide values in `provider-settings.json` in the app's config folder (`~/Library/Application Support/mokun/` on a Mac), per-project values in `.mokun/settings.json`, API keys in the OS keychain.

| Setting                   | Default                    | What it does                                   |
| ------------------------- | -------------------------- | ---------------------------------------------- |
| `provider`                | none — chosen on first run | Which model server to talk to                  |
| approval mode             | `accept-edits`             | `ask` / `accept-edits` / `full-auto` / `plan`  |
| `autoDetectContextLength` | `true`                     | Use the live server's context window           |
| `shellOsSandboxMode`      | `prefer`                   | OS shell sandbox: `off` / `prefer` / `require` |
| `writeReviewMode`         | `off`                      | Review writes: `off` / `risky` / `all`         |
| `searchBackend`           | `duckduckgo`               | `brave` or `searxng` instead                   |

Permission rules live in `.mokun/permissions.json` and the user / managed layers; allow rules from a cloned repository are ignored, so a repo cannot grant itself access. Everything else: [GUI guide](docs/GUI-Guide.md), [Guardrails](docs/Guardrails.md).

## Trust model

**You are the trust boundary.** Mokun reads and edits files in the workspace you open (in chat: its own chat folder plus folders you grant), runs shell commands and reaches the network where you allow it. Treat it like a capable local coworker with a keyboard. There is no Mokun account, and no analytics or crash reports.

| Concern          | Default                                                                                                                                                                              | Opt-in expansion                                                    |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| GUI ↔ runtime    | `127.0.0.1`, random port, per-launch token                                                                                                                                           | —                                                                   |
| Shell            | OS sandbox (Seatbelt, bubblewrap, Windows sandbox), workspace-write, offline; package registries only through an allowlisted proxy; destructive or secret-reading commands ask first | Full network, per-command `escalate` (always asks), `full-auto`     |
| File writes      | Sandboxed to the workspace / chat folder and checkpointed; secret paths always denied                                                                                                | Granted folders, `writeReviewMode`                                  |
| Permission rules | Allow rules only from user / managed layers; deny > ask > allow                                                                                                                      | Projects can add `ask` / `deny`                                     |
| Cloud and web    | No provider until you pick one; web tools on demand                                                                                                                                  | Cloud providers, MCP servers, search backends                       |
| iPhone           | Off; when on, `127.0.0.1:8790` with per-device tokens                                                                                                                                | "Allow connections from other devices" — keep it on LAN / Tailscale |

Details: [Architecture — Security model](docs/Architecture.md#security-model), [Threat model](docs/Threat-Model.md), [Guardrails](docs/Guardrails.md). Found a way around these boundaries? Please report it privately — see [SECURITY.md](SECURITY.md).

## Repository layout

```
packages/runtime          Agent loop, tools, providers, memory, MCP, IPC — all business logic
packages/host              `mokun` CLI, GUI server, headless exec, MCP server host
packages/core             Shared config, paths, utilities
packages/swift-gui        macOS app (SwiftUI)
packages/ios-gui          iPhone app
packages/MokunGUIKit      Shared Swift presentation helpers
packages/platform-helper  Native macOS helper (OCR, PDF editing)
apps/tauri-gui            Windows / Linux app (React + Tauri)
apps/tui                  Terminal client (`mokun`)
apps/browser-extension    Chrome / Edge / Brave extension (Manifest V3)
contracts/                Shared contracts and localization glossaries
marketing/                Website, promo video, brand drawings
scripts/  docs/           Build, release and staging scripts; documentation
```

Clients are presentation and API client only; the runtime binds an HTTP + WebSocket server to `127.0.0.1` on a random port with a per-launch token. See [Architecture](docs/Architecture.md) and the [code map](docs/Code-Map.md).

## Contributing

```bash
npm run verify:ci    # what CI fails on: typecheck, format, lint, ratchets, related tests
npm run check        # lint + format + typecheck + the whole test suite
```

Start with [CONTRIBUTING.md](CONTRIBUTING.md) — where to ask, report or propose, setup per part, commit style and the DCO sign-off — then [AGENTS.md](AGENTS.md) for the design rules, planes and owners; [Development](docs/Development.md) covers building and releasing. Questions go to [SUPPORT.md](SUPPORT.md); everyone here follows the [Code of Conduct](CODE_OF_CONDUCT.md). The README screenshots come from the Tauri client's capture harness with invented data: `npm run tauri:dev`, then `node apps/tauri-gui/scripts/readme-screenshots.mjs` (the terminal's come from `marketing/mokun_website/tools/capture-terminal.mjs`; the website's set: `marketing/mokun_website/tools/capture.mjs`).

## Documentation

[Docs home](docs/Home.md) · [Feature catalog](docs/Features.md) · [Architecture](docs/Architecture.md) · [Agent loop](docs/Agent-Loop.md) · [Knowledge systems](docs/Knowledge-Systems.md) · [Guardrails](docs/Guardrails.md) · [Verification harness](docs/Verification-Harness.md) · [GUI guide](docs/GUI-Guide.md) · [MCP](docs/MCP-Integration.md) · [Mokun as MCP server](docs/Mokun-MCP-Server.md) · [Skills](docs/Skill-System.md) · [Web engines](docs/Web-Engines.md) · [Glossary](docs/Glossary.md)

## Known limits

- The Mac app needs macOS 26 on Apple silicon. The Windows / Linux app follows the Mac app, and a few features reach it later.
- Small local models still lean on the harness — expect scaffolding, constrained tool modes and the occasional recovery.
- Network is opt-in: web tools, MCP servers, cloud providers and the iPhone app widen the attack surface once enabled. First web use downloads the donsetch page-rendering tool (6–18 MB) from its author's GitHub release, checks it against a pinned SHA-256 and keeps it in its own folder; without it, or where it cannot start (Windows on Arm before its late-2025 update), pages are read with the built-in reader.

## License

**No warranty.** Mokun is provided as is, without warranty of any kind (Apache 2.0, sections 7 and 8). It runs commands and changes files on your computer: keep backups or use version control, and review what you let it do. The sandbox, the approvals before edits and the checkpoints lower the risk; they do not remove it.

[Apache-2.0](LICENSE). Third-party components and bundled models are inventoried in [docs/License-Inventory.md](docs/License-Inventory.md) and [THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES), including the **donsetch** fetch engine (AGPL-3.0, not shipped: downloaded from its upstream release on first use and run as a separate process). The design templates come from the open-source Open Design project. The name Mokun, the cup logo and the wordmark are not covered by the license — see [TRADEMARKS.md](TRADEMARKS.md).
