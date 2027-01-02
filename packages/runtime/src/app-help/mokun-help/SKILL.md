---
name: mokun-help
description: Mokun's own manual, for questions about Mokun itself — the app this conversation runs in. Load it before saying how to set up, find, use or fix anything in Mokun, for example where a setting is, providers and models, approval modes, the shell sandbox and permissions, memory, projects, skills, connectors, agents and schedules, the browser pane and extension, voice, keyboard shortcuts, the `mokun` command in the terminal, backup, updates, the iPhone Companion, an error message Mokun showed, or why a Mokun feature is off or missing.
user-invocable: false
---

# Mokun help

Mokun is newer than your training data. Answer questions about it from the topics below, never from what you know of other apps: a guessed menu path is usually wrong. The topics are Mokun's own manual. They describe the Mac app; the Windows and Linux app follows it, and a topic says where a platform differs.

## How to answer

1. Pick the one or two topics that cover the question from the list below and read them with `read_skill_file`, using the path as listed. Read another only when those do not answer it.
2. When the answer depends on how this user's app is set up (which model or provider is in use, whether memory or the sandbox is on, whether a connector is signed in), check it with `mokun_app_status` instead of asking or assuming (a tool missing from this request's list is found with `search_mcp_tools` and run with `call_mcp_tool`). The defaults in the manual describe a new install, not this user's app: say what the user has set only from `mokun_app_status`.
3. Answer in the user's language with the exact place, written as the app writes it (Settings › Providers, then the control). Write a Settings page as a link the user can click to open it, for example `[Providers](mokun://settings/providers)`. Only the pages listed below have a link.
4. When the manual does not cover something, say so plainly and say where you would look; never invent a menu path, a setting or a shortcut.
5. Keep Mokun's internals (source files, setting keys, harness terms) out of the answer unless the user asks how Mokun works inside.

## Settings pages and their links

<!-- generated: settings-panes -->

- General: `mokun://settings/general`
- Appearance: `mokun://settings/appearance`
- Keyboard: `mokun://settings/keyboard`
- Voice: `mokun://settings/voice`
- Providers: `mokun://settings/providers`
- Personalization: `mokun://settings/personalization`
- Memory & search: `mokun://settings/memory`
- Chats & attachments: `mokun://settings/chats`
- Active tools: `mokun://settings/activeTools`
- Web & browser: `mokun://settings/webSearch`
- Shell & security: `mokun://settings/shell`
- Language servers: `mokun://settings/languageServers`
- Companion app: `mokun://settings/companion`
- Import data: `mokun://settings/dataImport`
- Backup: `mokun://settings/backup`
- Advanced: `mokun://settings/advanced`

<!-- /generated -->

A project's own settings are on the Settings tab of its home page, not in this list; Skills, Connectors and Agents are pages in the sidebar.

## Topics

<!-- generated: topics -->

- `topics/guide-about-the-gui-guide.md` — About the GUI Guide
- `topics/guide-code-mode-vs-chat-mode.md` — Code mode vs Chat mode
- `topics/guide-overview.md` — Overview
- `topics/guide-getting-started.md` — Getting started (Installation; Workspace)
- `topics/guide-layout.md` — Layout
- `topics/guide-chat.md` — Chat (Sending messages; Approval modes; File references (`@`); Attachments; Slash commands & composer intents; Working folder; Regenerate, edit and fork; Checkpoints (Code mode))
- `topics/guide-sessions.md` — Sessions
- `topics/guide-code-agent.md` — Code agent
- `topics/guide-settings-and-projects.md` — Settings and projects (Settings (all projects); Skills, Connectors and Memory; Project panes (this project); Shell approvals; On-device models; Backup)
- `topics/guide-providers.md` — Providers (Local models)
- `topics/guide-mcp.md` — MCP
- `topics/guide-memory.md` — Memory
- `topics/guide-skills.md` — Skills
- `topics/guide-voice.md` — Voice
- `topics/guide-agents.md` — Agents
- `topics/guide-chat-projects-chat-mode.md` — Chat projects (Chat mode)
- `topics/guide-design.md` — Design (Overview and sidebar; The preview bar; Selecting and changing an element; Page panel, controls and versions; Present; Board; Comments; Moving a page between surfaces)
- `topics/guide-companion-app.md` — Companion app
- `topics/guide-docsync.md` — DocSync
- `topics/guide-keyboard-shortcuts.md` — Keyboard shortcuts (Design viewers)
- `topics/guide-browser-extension.md` — Browser extension
- `topics/guide-in-the-terminal.md` — In the terminal
- `topics/guide-connection-status.md` — Connection status
- `topics/guide-right-inspector.md` — Right inspector
- `topics/features-about-the-feature-catalog.md` — About the Feature Catalog
- `topics/features-surfaces.md` — Surfaces
- `topics/features-code-agent-code-surface.md` — Code agent (Code surface)
- `topics/features-composer-slash-commands.md` — Composer slash commands (Your own slash commands)
- `topics/features-workspace-editing-tools.md` — Workspace & editing tools (Read / search / navigate; Write / edit; Git; Shell (background tasks))
- `topics/features-verification-quality.md` — Verification & quality
- `topics/features-web-downloads.md` — Web & downloads
- `topics/features-artifacts-chat-mode.md` — Artifacts (Chat mode)
- `topics/features-chat-projects-chat-mode.md` — Chat projects (Chat mode)
- `topics/features-chat-list-pin-and-archive.md` — Chat list: pin and archive
- `topics/features-working-folder-chat-cowork.md` — Working folder (Chat cowork)
- `topics/features-knowledge-systems.md` — Knowledge systems
- `topics/features-agents-mac-and-tauri.md` — Agents (Mac and Tauri)
- `topics/features-sub-agents-sessions-todos-run-goal.md` — Sub-agents, sessions, todos & run goal
- `topics/features-skills-rules.md` — Skills & rules
- `topics/features-project-hooks.md` — Project hooks
- `topics/features-checkpoints-rewind.md` — Checkpoints & rewind
- `topics/features-macos-app-ui.md` — macOS app UI
- `topics/features-mcp.md` — MCP
- `topics/features-terminal-client.md` — Terminal client
- `topics/features-headless-benchmark.md` — Headless / benchmark
- `topics/features-local-models-mokun-s-own-engine.md` — Local models (Mokun's own engine)
- `topics/features-settings-reference-high-signal.md` — Settings reference (high-signal)

<!-- /generated -->
