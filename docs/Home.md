# Mokun Documentation

Mokun is a local-first AI agent for code and knowledge work: a Node runtime driven by a native macOS app, a Windows and Linux app (Tauri), an iPhone companion, a terminal client, or headless from the CLI.

This hub is the **product + contributor** entry point. Engineering trackers and dated audits live under `docs/tracker/` on maintainer machines only (gitignored) — they record intent and history, not current behavior. When a doc and the code disagree, the code wins.

---

## Product guides

| Document                                        | Description                                                                    |
| ----------------------------------------------- | ------------------------------------------------------------------------------ |
| [README](../README.md)                          | Overview, quick start, known limits, feature summary, trust model              |
| [Feature catalog](Features.md)                  | Tools, surfaces, slash commands, artifacts, settings                           |
| [GUI Guide](GUI-Guide.md)                       | macOS app reference — layout, chat, settings, projects, shortcuts              |
| [In the terminal](GUI-Guide.md#in-the-terminal) | The `mokun` command: setup, options, keys                                      |
| [Knowledge Systems](Knowledge-Systems.md)       | Memory, DocSync, project knowledge                                             |
| [Web Engines](Web-Engines.md)                   | Search backends, page reading, deep research                                   |
| [Guardrails](Guardrails.md)                     | Project rules, checkpoints, permissions, OS shell sandbox, hooks, supply chain |
| [Verification Harness](Verification-Harness.md) | Post-write auto-verify, Done checks, project verify, regression ledger         |
| [MCP Integration](MCP-Integration.md)           | Connecting MCP servers (stdio / streamable-http, OAuth, MCP Apps)              |
| [Mokun as an MCP server](Mokun-MCP-Server.md)   | `mokun mcp` — expose chats, memory and task runs to other agents               |
| [Skill System](Skill-System.md)                 | `SKILL.md` packages, Claude Code plugins, installs, setup bundles              |
| [Companion app setup](ios-companion-setup.md)   | Phone client for the runtime on your computer                                  |

## Contributor guides

| Document                                                                | Description                                                                 |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| [AGENTS.md](../AGENTS.md)                                               | Design rules, planes and owners; one nested AGENTS.md per area — read first |
| [Code map](Code-Map.md)                                                 | Concern → owner module quick reference (Where to look)                      |
| [Glossary](Glossary.md)                                                 | House terms (plane, airlock, voice, latch, bridge, …) in plain words        |
| [Contributing](../CONTRIBUTING.md)                                      | Build, test, PR conventions                                                 |
| [Development](Development.md)                                           | Running the apps, bundling, Tauri, evals, release checklist                 |
| [Architecture](Architecture.md)                                         | System design, IPC protocol, security model                                 |
| [Agent Loop](Agent-Loop.md)                                             | Turn cycle, guards, recovery, sub-agents, history management                |
| [Local-LLM Optimizations](Local-LLM-Optimizations.md)                   | KV-cache stability, warm side calls, small-model reliability                |
| [Reliability & loop guards](Reliability-Monitoring.md)                  | Loop guard, thinking, empty/malformed turns                                 |
| [Model identity & capability plane](Model-Identity-Capability-Plane.md) | Serving-model observations, capability evidence, provider wire              |
| [Harness intentional exceptions](Harness-Intentional-Exceptions.md)     | Documented exceptions to structured harness control                         |
| [GUI design rules](GUI-Design-Rules.md)                                 | Shared controls and tokens for Mac and Tauri (cited by rule id)             |
| [Event-loop budget](Event-Loop-Budget.md)                               | What blocks the runtime's event loop, how it is measured, the 50 ms target  |
| [Threat model](Threat-Model.md)                                         | What Mokun protects, who it defends against, known gaps                     |
| [Theming](Theming.md)                                                   | Design tokens and themes across clients                                     |
| [Localization](Localization.md)                                         | UI translation: String Catalogs, Tauri sections, runtime display catalog    |
| [Environment variables](Environment.md)                                 | Every `MOKUN_*` variable the product reads                                  |
| [License inventory](License-Inventory.md)                               | Bundled third-party components and their licenses                           |

---

## Quick links

- **Settings** — Cmd+, in the app · [settings reference](GUI-Guide.md#settings-and-projects)
- **Project rules** — [AGENTS.md and other instruction files](Guardrails.md#project-rules-agentsmd)
- **Undo a run** — [checkpoints & restore](Guardrails.md#checkpoints--restore)
- **Permissions & sandbox** — [approval modes, rules, OS sandbox](Guardrails.md#permissions)
- **Verification** — [auto-verify and Done checks](Verification-Harness.md)
- **Memory** — [hybrid retrieval and on-device embeddings](Knowledge-Systems.md#memory)
- **Backup** — [local export / import](GUI-Guide.md#backup)
- **Trust model** — [README](../README.md#trust-model) · [Architecture security](Architecture.md#security-model) · [Companion app](ios-companion-setup.md)
- **Build** — [running the macOS app](Development.md#running-the-macos-app) · [Tauri client](Development.md#linux--windows-client-tauri)
- **Release** — [releasing](Releasing.md) · [release checklist](Development.md#release-checklist)
