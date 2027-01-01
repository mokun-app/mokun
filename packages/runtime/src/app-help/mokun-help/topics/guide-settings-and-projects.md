# Settings and projects

Settings is a dialog over the chat (dimmed, blurred backdrop; close with ✕, Esc or a click outside); a project's home is a page in the main area:

- **Settings** (**Settings** row at the bottom of the sidebar, **⌘,**) — one dialog for everything app-wide, stored once in `~/Library/Application Support/mokun/provider-settings.json` and shared by every chat project and code repo. What a project decides for itself is stored in the project's `.mokun/settings.json` and set on the **Settings** tab of its home; only an open design lists its panes in the dialog, as a **This project** group. Security-relevant choices (shell sandbox and approval, what is always allowed, write review, MCP, skills, sub-agents, memory links) take effect only when you set them in Mokun; the same values shipped in a cloned repo's file are ignored.
- **Project home** — click a project row in the sidebar. Its tabs are **Chats**, **Files** (Chat projects) or **Changes** (Code), **Knowledge** (instructions, sources, memories) and **Settings** (the project's own panes). A chat project's home also holds its documents, context paths, memory links and storage; its menu is **Project Settings…** in the row's Project actions.

Settings search also finds per-project options and opens the matching project pane.

Ask Mokun about its own settings in any chat: it answers from its built-in manual, checks how your app is set up, and links the page it names — a click opens that Settings page (Mac and Windows/Linux app).

### Settings (all projects)

Categories appear in this order. Memory & search and Import data speak for the general chats that belong to no project. Skills and Connectors are not in Settings: they are pages of their own in the sidebar (see _Skills, Connectors and Memory_ below). A project's own settings sit on its home.

| Pane                | What it holds                                                                                                                                                                                                                                                                                                                                                               |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| General             | Language of the app, notifications (off / important / all), Open Mokun at login, Updates (check automatically, Mac), Show welcome again                                                                                                                                                                                                                                     |
| Appearance          | Theme, text size, token usage, how answers appear (smooth / instant), tool-step detail, desk pet                                                                                                                                                                                                                                                                            |
| Keyboard            | Remappable shortcuts                                                                                                                                                                                                                                                                                                                                                        |
| Voice               | Dictation microphone and language, read-aloud voice, speed and output device                                                                                                                                                                                                                                                                                                |
| Providers           | Accounts, API keys (Keychain), endpoints, extra custom endpoints, which models appear in the composer                                                                                                                                                                                                                                                                       |
| Personalization     | Answer style (length, tone, structure, emoji, language, terse answers) and **About you**: instructions added to Mokun's own, never replacing them                                                                                                                                                                                                                           |
| Memory & search     | On-device search models (search by meaning, app-wide, on every tab), then the general chats' memory and document search — see _Skills, Connectors and Memory_ below                                                                                                                                                                                                         |
| Chats & attachments | Chat folder (applies after restart), largest image, design quality in every chat, default design system, Office rendering pack                                                                                                                                                                                                                                              |
| Active tools        | The tools every chat sends to the model, with their token cost; the less common ones start off and you can turn them on; a tool that is off stays reachable, a chat finds it when it needs it                                                                                                                                                                               |
| Web & browser       | One engine choice (built-in multi-search, Exa, DuckDuckGo, Brave, SearXNG), how pages are opened (JavaScript rendering), the bundled browser, the browser pane (developer mode, address-bar search engine), map lookups                                                                                                                                                     |
| Shell & security    | The app's default for every project: sandbox (When available / Always / Off), internet access, local servers (Mac), and which projects set their own; **Always allowed**: every command, folder, connector tool and website you allowed for all projects, with search and Clean up; permission rules (deny wins over ask, ask over allow); run every command without asking |
| Language servers    | Language servers per language: the ones installed or used in this project first, the rest behind **Show all**; one-click install for npm-based servers (exact versions from `packages/runtime/src/lsp/lsp-pin.json`, refreshed with `npm run lsp:update-pins`)                                                                                                              |
| Companion app       | See Companion app                                                                                                                                                                                                                                                                                                                                                           |
| Import data         | Memories, chats and projects from ChatGPT, Claude and other assistants; every import made so far and its undo, which keeps imported chats you have continued and names what stayed. On the Code tab it leads to the Chat tab                                                                                                                                                |
| Backup              | Local backup (export, import merge / replace; optional password), **Share setup** (`.mokun-setup` export / import), settings file export / import                                                                                                                                                                                                                           |
| Advanced            | Context (match the model's context size automatically, fixed size, room kept for the answer), Connection (timeout, retries), projects kept ready in the background, Save tokens (compact tool data), rebuild the project index, reset; harness counters and task budget under **For developers**                                                                            |

The main model and the thinking level are chosen in the composer only. Designs keep their own thinking level: they run at **Low** until you pick another one, on the Design start page or in the design's chat, and that pick leaves your other chats alone. Task Budget is a usage meter: this-submit tokens when observed, session sums only when every counted turn has provider usage. Cost shows as **Provider-reported** when the host sent `usage.cost`; for a hosted endpoint without it, Mokun shows an **Estimated** cost from list prices; a local endpoint shows tokens only.

### Skills, Connectors and Memory

Three pages hold what Mokun can do, use and remember in your general chats (the chats of no project): **Skills & Plugins** and **Connectors** are sidebar rows under Automations and open in the main area; **Memory & search** is a Settings page.

| Page            | What it holds                                                                                                                        |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Skills          | Use skills; installed skills, add a skill, browse the registry, Claude Code plugins. Available in every chat.                        |
| Connectors      | Use connectors; the ready-made catalog (one click, sign-in in the browser), then your custom connectors. Available in every chat.    |
| Memory & search | Use memory in general chats (off by default), Remember automatically, the stored memories; Search documents and the indexed folders. |

A project's home (Settings tab) shows the same sections for that project only: its own switch, its own skills and connectors on top of the app's (the sidebar pages), and its own memory. The app's skills and connectors also apply in every project unless the project turns them off; memory is never shared between projects.

### Project panes (this project)

These are the **Settings** tab of a project's home (for an open design, the **This project** group of the Settings dialog). A value the project sets itself is marked **Only in this project**, with an arrow that gives it back to the app; a dot marks each section that holds one. Everything unmarked follows the app, and **App settings** leads to the app's page of the same settings.

| Pane             | Modes | What it holds                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| General          | both  | A chat project's name, look, pin, working folder and design system; the project's folder; archive and delete                                                                                                                                                                                                                                                                                  |
| Connectors       | both  | Use connectors in this project; the project's custom connectors, Add for this project                                                                                                                                                                                                                                                                                                         |
| Skills           | both  | Use skills in this project; installed skills, add a skill, browse the registry, Claude Code plugins                                                                                                                                                                                                                                                                                           |
| Hooks            | code  | Commands that run on their own while the agent works, grouped by what declares them (the project, your own file, Claude Code, each plugin, your organization): one switch for the project, one per hook you allowed, **Allow hooks** for what is new or changed (Mokun also asks when you open the project), **Edit as JSON…** for the project's file, and the skills whose hooks you allowed |
| Memory & search  | both  | Remember automatically; a chat project's linked project memories; Search documents, sharper search everywhere (reranker) and the indexed files, with the ones that could not be read; for code projects DocSync: fetch docs for the project's stack, the detected libraries and Sync Now                                                                                                      |
| Shell & security | both  | Sandbox, internet access and local servers, the app's value until the project sets its own (a chat project always follows the app); code projects add Docker (Mac and Linux), project files writable or read-only and block npm install scripts; **Always allowed** in this project; code projects also ask before writes, permission rules and run every command without asking              |

Sub-agents on the same local server as the main model slow it down unless the server serves several requests at once (llama.cpp `--parallel ≥ 2`); a separate provider or a remote model avoids this.

### Shell approvals

When a tool call needs approval, a card appears in the composer above the text field — never a modal — with the full command, what it runs on and what shell safety flagged:

- **Allow once** (Return) — this call only
- **Always** (A) — remembers the suggested command for this project; its menu offers all projects, and every command of the same program ("All commands with npm"). For a connector it allows that tool everywhere, for a path prompt the folder. Every answer is listed under Shell & security → **Always allowed**, in the project or in Settings, and can be taken back there
- **Deny** (Esc)

Return and Esc also work while the cursor stands in the empty message field; A does not, because a message may start with it. When the agent asks a question with options, the keys 1–9 pick one in the same way.

A command flagged as destructive or secret-exposing loses **Always**; a command that would write secrets is refused outright (**Close**). The card has **no auto-timeout**. If saving an **Always** rule fails, the call is denied and a message says so.

| Tool result prefix                   | Meaning                               |
| ------------------------------------ | ------------------------------------- |
| `[permission denied by user]`        | You denied the command                |
| `[permission denied: superseded]`    | A newer command needed approval first |
| `[permission denied: run cancelled]` | Run stopped while the card was open   |

With the OS sandbox active, ordinary commands run inside it without a card; a command that needs to leave the sandbox (`escalate`) always asks and is never remembered.

Supply-chain guardrails: see Verification Harness.

### On-device models

**Embeddings need no endpoint.** Mokun bundles EmbeddingGemma 2 (worker-thread ONNX); semantic memory and knowledge stay cold until first use. **Search by meaning** (Settings → Memory & search) turns it off for every project — keyword search still works.

**The document reranker is bundled too.** Qwen3-Reranker 0.6B rescores document hits on this Mac: it needs about 3 GB of memory while a search runs and frees it again after a few idle minutes. Searches in a chat's working folder use it by default; **Sharper search everywhere** (project settings → Index) extends it to every search in a project. **Search by meaning** off turns both models off.

### Backup

**Export Mokun data…** writes a zip of `~/Library/Application Support/mokun` (chats, attachments, memories, settings and project workplans; not API keys, which stay in the Keychain, nor checkpoints or the knowledge index, which is rebuilt on demand; app logs, debug traces and language-server data only when you tick them). With **Protect with a password** the file is encrypted with a password you cannot recover and chats stay exactly as stored; without it, text in chats that looks like a key or token is replaced by a placeholder. **Import (merge)** skips session ids that already exist and keeps your local `memories.db` (the archive's memories are not imported when you already have one); **Import (replace)**, in the pane's danger zone, overwrites matching chats and `memories.db` after a copy-aside of the old database (`memories.db.bak-<timestamp>`, only the newest is kept, never exported) and is all or nothing. Access to folders outside a project's own folder comes back switched off until you confirm it on this computer; access this computer had already granted stays on. Saving the zip to iCloud Drive is a file copy, not a live sync — to move data to another Mac, export here and import there.
