# GUI Guide

A complete reference for the Mokun macOS app. Windows and Linux use the Tauri client in [`apps/tauri-gui`](../apps/tauri-gui/PROJECT_MAP.md), which talks to the same runtime and follows the Mac app; this guide describes the Mac app.

**Updates.** The Mac app is signed with a Developer ID, notarized by Apple and updates itself (app menu → **Check for Updates…**); the Windows app updates itself too. Both show what is new before they install an update. Linux has no self-update: install the new `.deb` or `.rpm` over the old one. The Windows installer has no Windows certificate yet, so SmartScreen may warn on the first run.

---

## Code mode vs Chat mode

Mokun has three surfaces: **Code**, **Chat** and **Design**. The **Code / Chat / Design** switch sits at the top of the conversation column (the welcome screen offers Code and Chat on first launch; Help → **Show welcome again…** brings it back), and **⌘1 / ⌘2 / ⌘3** jump between them. Design is a tab of the same app that works on the same runtime as Chat (see [Design](#design)). The table compares Code and Chat:

|                      | **Code mode**                                                                                            | **Chat mode**                                                                        |
| -------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| **Workspace**        | Required — open a repo folder                                                                            | Optional — chats live in chat projects; a working folder can be attached per chat    |
| **Best for**         | Fixes, refactors, shipping code                                                                          | Thinking, writing, research, artifacts, Office files                                 |
| **Terminal**         | Bottom terminal drawer (tabbed PTY) + inspector **Run log**                                              | No PTY. **Run log** tab when a working folder is set or the chat ran `shell_*` tools |
| **Inspector**        | Files / Uncommitted files (git repos) / Run log                                                          | Overview / Run log. HTML Canvas is a column beside chat, not a tab                   |
| **Editor**           | Code editor beside the chat, **Go to File** (⌘P)                                                         | —                                                                                    |
| **Checkpoints**      | **Restore checkpoint** on user messages; per-file **Undo** / **Redo** in the turn's Files Changed review | Hidden                                                                               |
| **Regenerate**       | —                                                                                                        | Last assistant turn; earlier turns **Fork from here**                                |
| **Chat projects**    | —                                                                                                        | **Projects** tree in the sidebar; a project's home opens from its row                |
| **Project settings** | General, Connectors, Skills, Memory & search, Shell & security                                           | General, Connectors, Skills, Hooks, Memory & search, Shell & security                |

All three surfaces share: the session sidebar, providers, model and thinking pickers, approval modes, memory, skills, MCP, settings and voice I/O.

Full capability matrix: [Features.md — Surfaces](Features.md#surfaces).

---

## Overview

The Mokun macOS app is a native SwiftUI application (**macOS Tahoe 26+**, Apple Silicon only). It launches the Node.js runtime as a child process, connects to it over an authenticated local HTTP/WebSocket IPC channel (`127.0.0.1`, per-launch token), and renders the full agent experience — chat, sessions, settings, memory, skills, MCP, DocSync and backup — in a single native window. One runtime hosts several chats at once: switching chats never stops a running one.

No browser. No Electron. No network traffic to external services except your configured LLM provider and the tools you use (web search, MCP servers, downloads).

---

## Getting started

### Installation

```bash
npm install && npm run build
./scripts/bundle-runtime.sh
```

Open `packages/swift-gui/Mokun.xcodeproj` in Xcode and press **Cmd+R**. See [Development.md](Development.md) for the full build and install steps.

`bundle-runtime.sh` stages the pinned, checksum-verified Node.js release (`scripts/stage-node.mjs`) into the app's resources; the app uses that bundled Node first and otherwise looks in Homebrew (`/opt/homebrew/bin`), `/usr/local/bin`, `/usr/bin`, nvm and fnm.

### Workspace

The sidebar lists every project in one **Projects** tree, with its chats underneath. In Code mode:

- **Open folder…** (⌘O, or the **+** of the Projects section) adds a repo folder; on the Mac a folder also opens when you drop it on the Mokun icon in the Dock, choose **Open With** in the Finder or run `open -a Mokun <folder>`; with no workspace open, the Code tab shows a start page with a prompt box and the folder it starts in
- Click a project row to open its home (Chats, Changes, Knowledge, Settings); the row's **Project actions** menu opens project settings, reveals the folder or archives the project
- The last-used workspace is reopened on launch

---

## Layout

The window supports sizes from **640 × 600 points** upward, including tiling and
full screen. Supporting columns collapse before the primary content becomes too
narrow; sidebar buttons keep navigation and the inspector accessible in compact
windows. The inspector button and **⌘⌥I** show a docked inspector when it fits, or
open a compact popover otherwise. Resizing does not overwrite the saved inspector
preference.

The code editor and chat Canvas fill the main area when there is insufficient
space to show them beside the transcript. Close the editor/Canvas to return to
chat; resizing wider restores the split. The transcript stays mounted through
these changes. Settings replaces its category sidebar with a category menu and
search field in narrow panes. Composer controls wrap to two rows when needed,
and the terminal's displayed height is capped to leave space for conversation.

One resolver decides the columns (`Views/MainShellLayout.swift`, asserted against
`contracts/shell-layout.json`), following Apple's [window guidance](https://developer.apple.com/design/human-interface-guidelines/windows)
and [inspector guidance](https://developer.apple.com/videos/play/wwdc2023/10161/).

```
┌─────────────────┬──────────────────────────────────────────────────────┐
│   Sidebar       │  Detail pane        [ Code | Chat | Design ]         │
│                 │                                                      │
│  + New chat     │  Message timeline                                    │
│  Search         │  · user messages (right)                             │
│  Library        │  · assistant answers (markdown)                      │
│  Automations    │  · turn steps (collapsible rail)                     │
│  Skills & Plugins│ · sub-agent runs, files changed, created files      │
│  Connectors     │                                                      │
│  Projects       │                                                      │
│   (chats under  │                                                      │
│   each; pinned  │  ┌── Composer ──────────────────────────────────┐   │
│   first)        │  │  approval / question bars when pending        │   │
│  Archive        │  │  [text field …]                               │   │
│  ───────────    │  │  [+] model · thinking · mode · ◔ context  [⏎] │   │
│  Settings    ⚙  │  └──────────────────────────────────────────────┘   │
└─────────────────┴──────────────────────────────────────────────────────┘
```

The **Library** row exists in Chat mode only; Code mode starts with **Automations**. **Automations**, **Skills & Plugins** and **Connectors** open their page in the main area on both tabs, like Library; Skills and Connectors there speak for the app, whichever project is open. In **Chat mode**, opening an HTML artifact or whiteboard adds a Canvas column between the transcript and the inspector: sidebar · chat · canvas · inspector. Full screen Canvas fills the middle; Close restores the layout above.

---

## Chat

### Sending messages

Type in the composer and press **Return** to send.

- **Shift+Return** — insert a newline without sending
- While the agent is generating, the send button becomes **Stop** (⌘., or **Esc** in the message field); a message sent meanwhile is queued and sent when the turn finishes, or once you are done editing it; **Send now** on a queued message lets the running work take it in after its current step
- A command that runs for more than a few seconds has a round **stop** button of its own on its line: it ends only that command, and the answer goes on with what the command printed so far
- **⌘L** focuses the composer, **⇧⌘M** opens the model and thinking picker
- **⌘K** opens Search (chats, projects and files)

The composer's **+** menu attaches files, sets a working folder (Chat mode), and toggles skills (for the workspace) and MCP servers (for this chat). Beside it sit the model picker, the thinking-level picker (the levels the live model offers), the approval-mode picker and the context ring, which opens the session overview (model, context use, todos, tokens and cost).

### Approval modes

The approval-mode picker sets how much the agent may do in this chat without asking; **Shift+Tab** in the message field goes round Accept edits, Plan and Ask; Full auto is only in the picker:

| Mode                                       | Behavior                                                                                                                                                                                                                                                                   |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Ask before edits** (`ask`)               | File edits and commands that may change files ask first                                                                                                                                                                                                                    |
| **Accept edits** (`accept-edits`, default) | File edits, deletes and sandboxed commands run; flagged or unsandboxed commands, commits and pushes ask. A commit can be allowed for the rest of the chat; `/commit` and **Look after it** already are your order to commit, unless it starts one of your repo’s Git hooks |
| **Full auto** (`full-auto`)                | Runs without dialogs; destructive or secret-touching commands still ask                                                                                                                                                                                                    |
| **Plan** (`plan`)                          | Read-only — the agent answers with a plan; **Approve plan** (Return while the message is empty) switches back to Accept edits and continues; where the plan lists its steps, untick the ones to leave out                                                                  |

### File references (`@`)

Type `@` or `#` in the composer to open the file autocomplete popup (workspace files). At the very start of a message `@` lists your agents first:

- **↑↓** — navigate suggestions
- **Return** / **Tab** — insert the selected path as `@path` (`@"my path"` when it holds a space)
- **Esc** — dismiss

An `@path` reference (or `#path`) to a workspace **image** is attached as an image; any other path stays in the text, and the agent reads the file with its tools. **Mention in Chat** in the Files explorer inserts the same reference.

### Attachments

Attach files with **+ → Attach files**, drag and drop, or paste. The runtime identifies each file by its content (not its extension) and keeps a copy with the chat. Up to 20 attachments per message, 64 MB per file. A click on an attachment shows it before you send (Windows and Linux: text taken from the terminal).

- **Images** go to the model as pixels (scaled down to Settings → Chats & Attachments → **Largest image**). Images always go to the chat's model; if it cannot read them, pick a vision-capable model in the composer.
- **Documents** — PDF, Word/RTF/ODT, Excel/ODS/CSV, PowerPoint/ODP, EPUB, email, iWork, text and code — are read through the runtime's document plane; scanned pages and images are OCR'd (Apple Vision on this Mac, bundled PP-OCRv5 as fallback). The content reaches the model as document context, not as visible text in your message.

Answers that cite an attachment link back to the page.

Pasted text of any length stays in the text field; pasted files and pictures become removable attachment chips.

### Slash commands & composer intents

Type `/` at the start of the composer for the command palette. It starts with the three commands you used last, then Mokun's own, with those for code first in Code mode, then your skills. Keep typing to search the names; descriptions are searched only when no name matches. Examples:

| Command                                                                       | Use for                                                 |
| ----------------------------------------------------------------------------- | ------------------------------------------------------- |
| `/dashboard` `/planner` `/tracker` `/whiteboard`                              | Specialized artifacts                                   |
| `/artifact` `/prototype`                                                      | General HTML pages and apps                             |
| `/report`                                                                     | A designed report page (chat)                           |
| `/widget` `/table`                                                            | Compact inline chat widgets                             |
| `/research` `/summarize` `/compare` `/explain`                                | Analysis                                                |
| `/debug` `/fix` `/test` `/verify` `/review` `/security` `/refactor` `/commit` | Code workflows (Code mode)                              |
| `/plan` `/handoff` `/goal`                                                    | Planning and long runs                                  |
| `/compact`                                                                    | Summarize the conversation now to free context          |
| `/clear`                                                                      | A new chat; the one you leave stays in the list         |
| `/resume`                                                                     | Search your chats and go on with one                    |
| `/model` `/context`                                                           | Open the model picker, or what fills the context window |
| `/hooks` `/mcp` `/skills` `/permissions` `/memory` `/agents`                  | Open that page; nothing is sent                         |

Commands add intent to your message; they do not switch modes. The palette also lists skills, [your own command files](Features.md#your-own-slash-commands) (`.mokun/commands`) and MCP prompts (`/mcp__<server>__<prompt>`). Mokun also recognizes plain-language artifact requests ("build a dashboard…") and steers them to the matching artifact family.

Full list: [Features.md — Composer slash commands](Features.md#composer-slash-commands).

### Working folder

Composer **+ → Work in a folder** attaches a folder to the chat (Chat mode); the chip above the composer names it (× detaches it).

- **Index progress.** A thin ring and the percentage show how much of the folder is searchable; a check means ready, an orange mark means some files could not be read. Click the chip for details: overall progress with an estimate (only once it has been measured), the stages (finding files, reading contents, reading scans, understanding contents) with counts and time, files that could not be read (**Open**), and **Pause / Resume**. You can ask questions right away — files you ask about are prepared first.
- **Sources.** Source chips under an answer open the cited file; PDF citations open at the page.
- **Created files.** Files Mokun writes appear as cards under the answer with **Show in Finder**, **Preview** (Quick Look) and **Open**.
- **Recordings.** When the folder holds audio or video, the chip's details show how many recordings there are and how long they run. **Make searchable…** opens a confirmation with the estimated transcription time; after you confirm, they are transcribed in the background (new recordings too) and become searchable. **Stop transcribing** turns it off. Transcripts stay in Mokun's cache — the folder is not changed.
- **Inline previews.** Selecting a Word, Excel or PowerPoint file shows its pages inline — the same pages the agent looks at — with the page count and which renderer drew them (Quick Look, an installed LibreOffice or the Office rendering pack).
- **Office rendering pack.** Settings → Chats & Attachments → **Office rendering** offers a pinned LibreOffice build for page previews and old `.doc` / `.xls` / `.ppt` files. It shows the download and disk size first and installs only after you confirm; **Remove** deletes it again.

### Regenerate, edit and fork

In Chat mode, the last assistant answer offers **Regenerate** (message actions or context menu); earlier answers offer **Fork from here**. User messages offer **Edit** and **Fork** in both modes. **Fork** at an answer opens a copy that ends with it. At one of your messages the copy ends before it, and its text waits in the message field to change and send; files of that message stay in the old chat. The copy is named after the old chat, with a number. A fork copies only the conversation: in Code mode both chats work on the same project files, which a line in the fork says. **Restore checkpoint** stays with the chat the messages came from. Answers also offer **Copy**, **Copy as Markdown** and **Read aloud**.

**File → Export as Markdown / HTML / PDF…** exports the open chat.

### Checkpoints (Code mode)

Every message you send starts a checkpoint — files are snapshotted before the agent's first write, and shell commands are covered by ghost snapshots. Hover one of your messages and click **Restore checkpoint** to rewind both the workspace files _and_ the conversation to just before that message (the confirmation names the files that change; later checkpoints are undone too). Commits made since that message stay in the repository, and a line in the chat names them. **Undo** under the "Checkpoint restored" line brings the files and the messages back until you send the next message.

The **Changes** column of a code project has three views: **Last answer**, **Uncommitted** and **Commits**. **Commits** lists the commits of the branch the chat works on, with the ones no remote has yet on top; the search finds a word of a message, a name or the start of an ID. A commit opens with its message and the changed lines of each file. **Ask about this** attaches it to your next message, **Copy ID** copies its full ID, and **Undo in a new commit** takes it back with `git revert` after asking you. If later commits or your uncommitted changes are in the way, nothing is changed and Mokun says what blocks it. The view has no graph and rewrites nothing.

The card under an answer lists what the turn left behind, files a command changed included; one that came and went is not on it. A file whose change you put on git's stash since is marked **Stashed**, and while no changed file is left, **Uncommitted files** says how many stashes there are. To undo a single file instead, click **Review** on this **Files Changed** card: the changes open beside the chat, and each file has **Open** and **Undo**, which turns into **Redo**; the conversation stays as it is. A click on a changed line there takes a comment; all comments wait as one chip in the composer and go out with your next message, also without any text. When a later answer changes files, the open review moves on to them, unless a comment is waiting; a review of an earlier answer says so and offers **Show the latest**. In Code mode the column switches between **Last answer** and **Uncommitted**, which shows everything not committed yet and can discard a file or a single hunk. A new file that is discarded is deleted for good, and Mokun says so before. A file you discard counts as undone on the answer's card too, without **Redo**. There are no `/rewind` or `/checkpoints` commands.

**Commit** on the strip above the composer opens a card with the changed files and a message Mokun has already written. What this chat changed is ticked; other open changes are listed below it, unticked (files you staged yourself come before both). The arrow beside a changed file opens the places that changed in it, each with its own tick: a dash in the file’s box means only part of it goes in, and what you leave out stays in your file as it is, still uncommitted. A file the chat changed on top of open work that was already there (**Also changed outside this chat**) starts with the chat’s own places. New, deleted and image files go in whole. **All files** ticks or clears the list. Change the message if you like, then commit; the chat goes on as before.

**Look after it** on the same strip appears once the branch has an open pull request on GitHub. The chat then fixes failing checks and works on review comments until the pull request is merged or closed, or you stop it; each event is a line in the chat, the end too. You choose what it does, and whether it may push without asking; the question before a push names the commits it sends. Mokun never merges, and only comments of people who may write to the repository count. If a check fails again after a fix, or the branch conflicts with its base, it asks you how to go on; when everything is ready to merge, you get a notification. What the chat answers stays in the chat: Mokun writes nothing on GitHub by itself, and a reply you had the chat post there does not come back as a new comment. This works while Mokun is running and needs the GitHub CLI (`gh`), signed in.

The Files panel's search field finds file names, or, switched to **File contents**, the lines inside the project's files; a click opens the file at that line. The search window has the same search in its **In files** tab; in Code mode ⌘⇧F opens it there.

See [Guardrails](Guardrails.md#checkpoints--restore) for details.

---

## Sessions

Sessions are full conversation histories, stored in `sessions.db` (SQLite) under `~/Library/Application Support/mokun/sessions/` and listed per project or chat project. The `*.json` files beside the database are the import source and the export format (`mokun session export`) — never a second live copy.

| Action                       | How                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| New chat                     | **New chat** at the top of the sidebar (⌘N); the button beside it starts an incognito chat (⇧⌘N) — in Chat always a chat without a project; a project's own row, its menu or its home start one inside it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| New chat in a worktree       | In the composer of a new code chat, change **Project folder** to **New worktree** (git repos), with a branch name if you like. The chat then works on a branch of its own in its own git worktree, and your files stay as they are. A worktree starts from your last commit; the menu says how many uncommitted files stay behind in the project folder. The worktree lies in Mokun's data folder, outside your project, so your tests and linters never pick it up; the installed packages (`node_modules`, `.venv`) of the project folder are linked into it; the file tree, search, editor, links to files, **Uncommitted files**, **Changes**, **Commit** and new terminals beside it all use the worktree. A branch symbol marks such chats in the sidebar |
| Bring a worktree back        | The branch name above the files opens a menu. **Merge into main…** commits what is left, merges the branch into the one your project folder is on, removes the worktree and its branch and lets the chat go on in the project folder. If both sides changed the same lines, nothing is merged, and **Combine in the chat** has Mokun bring them together in the worktree first. **Discard worktree…** throws it away. **Merge into main…** is also in the git menu above the message field, and is its button once everything is committed                                                                                                                                                                                                                      |
| Switch                       | Click any session; a running chat keeps running in the background                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Rename, pin, archive, delete | Click **…** on the chat, or right-click it (delete asks for confirmation)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Search                       | **Search** row (⌘K) — chats, projects and files (delivered ones, and the open code project's own); **Find in chats or files** (⌘⇧F; in Code mode the project's files) — titles, message text and semantic hits; a chat found by a passage opens at that message                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

Pinned chats sort first; archived chats leave the list (an open one closes) and live behind the **Archive** row at its end. The last active session is reopened on relaunch.

Deleting a chat removes its transcript, its traces and the files generated under `chats/<session-id>` (Chat mode). Stop an active turn before deleting. A failed cleanup keeps the transcript so a retry can finish the remaining work. Project-level uploads and memories are shared and stay.

---

## Code agent

Code mode runs **one autonomous agent (Mokun)** — there is no mode picker. It reads files, thinks, edits, and verifies in one loop; best for local models. Review and audit asks are recognized per message (run goal `investigate` vs `change`), and the agent corrects a misread with `request_run_goal`.

**Sub-agents** need no setting. The agent delegates a self-contained task with `spawn_subagent` when you ask it to, when a skill says so, or for a large read-only investigation:

| Type          | Description                                                                                                                                                                                                                                                                              |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`explore`** | Read-only: locate code, trace behavior, review, plan.                                                                                                                                                                                                                                    |
| **`general`** | The main agent's code tools (minus the sub-agent tools — no recursion): investigate, edit, run commands, verify. In a git repo it works in its own worktree and is merged back afterwards; a copy that could not be merged stays and is listed in the project, where you can discard it. |
| named         | Agents defined in `.mokun/agents/*.md` (also read from `.claude/agents` and plugins).                                                                                                                                                                                                    |

Named agents are the same files you can start yourself from the [Agents](#agents) page. A sub-agent explores the repo itself (up to 50 turns per run) and returns a report — the main agent sees only that report. `background: true` returns at once and the report arrives later; the main agent cannot finish its answer while a background report is outstanding. `subagent_task` messages a sub-agent (a finished one resumes with its conversation intact; a running one reads the message at its next turn), waits for background reports, stops a run, or lists the roster. You stop a single running sub-agent with the square in its details (`Ctrl+D` in the terminal client); the answer goes on with what it had found. Sub-agent writes are booked and verified like the main agent's own. The iOS Companion never gets sub-agents.

---

## Settings and projects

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
| Companion app       | See [Companion app](#companion-app)                                                                                                                                                                                                                                                                                                                                         |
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

| Pane             | Modes | What it holds                                                                                                                                                                                                                                                                                                                                                                    |
| ---------------- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| General          | both  | A chat project's name, look, pin, working folder and design system; the project's folder; archive and delete                                                                                                                                                                                                                                                                     |
| Connectors       | both  | Use connectors in this project; the project's custom connectors, Add for this project                                                                                                                                                                                                                                                                                            |
| Skills           | both  | Use skills in this project; installed skills, add a skill, browse the registry, Claude Code plugins                                                                                                                                                                                                                                                                              |
| Hooks            | code  | Commands that run on their own while the agent works, grouped by what declares them (the project, your own file, Claude Code, each plugin): one switch for the project, one per hook you allowed, **Allow hooks** for what is new or changed (Mokun also asks when you open the project), **Edit as JSON…** for the project's file, and the skills whose hooks you allowed       |
| Memory & search  | both  | Remember automatically; a chat project's linked project memories; Search documents, sharper search everywhere (reranker) and the indexed files, with the ones that could not be read; for code projects DocSync: fetch docs for the project's stack, the detected libraries and Sync Now                                                                                         |
| Shell & security | both  | Sandbox, internet access and local servers, the app's value until the project sets its own (a chat project always follows the app); code projects add Docker (Mac and Linux), project files writable or read-only and block npm install scripts; **Always allowed** in this project; code projects also ask before writes, permission rules and run every command without asking |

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

Supply-chain guardrails: see [Verification Harness](Verification-Harness.md#supply-chain--shell-guardrails).

### On-device models

**Embeddings need no endpoint.** Mokun bundles EmbeddingGemma 2 (worker-thread ONNX); semantic memory and knowledge stay cold until first use. **Search by meaning** (Settings → Memory & search) turns it off for every project — keyword search still works.

**The document reranker is bundled too.** Qwen3-Reranker 0.6B rescores document hits on this Mac: it needs about 3 GB of memory while a search runs and frees it again after a few idle minutes. Searches in a chat's working folder use it by default; **Sharper search everywhere** (project settings → Index) extends it to every search in a project. **Search by meaning** off turns both models off.

### Backup

**Export Mokun data…** writes a zip of `~/Library/Application Support/mokun` (chats, attachments, memories, settings and project workplans; not API keys, which stay in the Keychain, nor checkpoints or the knowledge index, which is rebuilt on demand; app logs, debug traces and language-server data only when you tick them). With **Protect with a password** the file is encrypted with a password you cannot recover and chats stay exactly as stored; without it, text in chats that looks like a key or token is replaced by a placeholder. **Import (merge)** skips session ids that already exist and keeps your local `memories.db` (the archive's memories are not imported when you already have one); **Import (replace)**, in the pane's danger zone, overwrites matching chats and `memories.db` after a copy-aside of the old database (`memories.db.bak-<timestamp>`, only the newest is kept, never exported) and is all or nothing. Access to folders outside a project's own folder comes back switched off until you confirm it on this computer; access this computer had already granted stays on. Saving the zip to iCloud Drive is a file copy, not a live sync — to move data to another Mac, export here and import there.

---

## Providers

Settings → **Providers**. Mokun supports 28 provider types:

| Provider             | Type  | Notes                                                                                                                      |
| -------------------- | ----- | -------------------------------------------------------------------------------------------------------------------------- |
| Mokun                | Local | Runs models itself with the bundled llama.cpp, no other app needed. See [Local models](#local-models)                      |
| LM Studio            | Local | OpenAI-compatible at `localhost:1234`                                                                                      |
| Ollama               | Local | `localhost:11434` by default                                                                                               |
| llama.cpp            | Local | `llama-server`; `127.0.0.1:8080/v1` unless you set an address. A running one is also found on `:9931`, its current default |
| OpenAI               | Cloud | API key required                                                                                                           |
| Azure OpenAI         | Cloud | Endpoint + API key + deployment names                                                                                      |
| Anthropic            | Cloud | API key + optional base URL override                                                                                       |
| OpenRouter           | Cloud | API key required                                                                                                           |
| Google Gemini        | Cloud | API key required                                                                                                           |
| DeepSeek             | Cloud | API key required                                                                                                           |
| Mistral              | Cloud | API key required                                                                                                           |
| xAI (Grok)           | Cloud | API key required                                                                                                           |
| Groq                 | Cloud | API key required                                                                                                           |
| Together AI          | Cloud | API key required                                                                                                           |
| Fireworks AI         | Cloud | API key required                                                                                                           |
| Eden AI              | Cloud | API key; one key for many labs (`provider/model` ids), global or EU                                                        |
| Cerebras             | Cloud | API key; very fast open-weight inference                                                                                   |
| SambaNova            | Cloud | API key; fast open-weight inference                                                                                        |
| DeepInfra            | Cloud | API key; low-cost open-weight hosting                                                                                      |
| Novita AI            | Cloud | API key; low-cost open-weight hosting                                                                                      |
| Nebius               | Cloud | API key; Nebius Token Factory                                                                                              |
| Moonshot AI          | Cloud | API key; Kimi models, international or China endpoint                                                                      |
| Z.AI                 | Cloud | API key; GLM models, international, coding plan or China (BigModel)                                                        |
| Alibaba Model Studio | Cloud | API key; Qwen via DashScope, Singapore, Beijing or Virginia                                                                |
| MiniMax              | Cloud | API key; international or China endpoint                                                                                   |
| OpenCode Go          | Cloud | API key; open-weight coding models on the OpenCode Go plan                                                                 |
| ChatGPT              | Cloud | Sign in with your ChatGPT plan; no API key                                                                                 |
| Custom               | Any   | OpenAI-compatible endpoint + optional API key; add as many as you need                                                     |

API keys are stored in the macOS Keychain — never written to disk in plaintext. The local providers (LM Studio, Ollama, llama.cpp) take an optional key too, for `llama-server --api-key`, LM Studio authentication or a reverse proxy: it is kept as `providerApiKey:<id>`, sent as `Authorization: Bearer` on every request and on the model fetch and server detection to that provider's own loopback address, and omitted while the field is empty.

Eden AI through OpenCode Go are catalog providers (ChatGPT signs in instead of taking a key): one runtime row each (`ProviderMeta.keyedCredentials`), the key stored as `providerApiKey:<id>`, an optional base URL with the provider's official endpoints (region, plan) one click away. Their dialects come from the existing wire owners: Moonshot, Z.AI and MiniMax get the native `thinking` fields, Alibaba the DashScope `enable_thinking` dialect, Eden AI, DeepInfra, Novita and Nebius the multi-lab aggregator policy, Cerebras and SambaNova the strict Chat Completions policy. Cerebras, DeepInfra and Moonshot receive the per-chat `prompt_cache_key`; the others cache automatically.

**Model facts (context window, vision, reasoning, prices).** Mokun reads them from the server first: the loaded window of a local stack, then the provider's own model listing (Anthropic `max_input_tokens`, Gemini `inputTokenLimit`, `context_length`-style fields on OpenAI-compatible `/models`). A hosted model the listing does not describe is looked up on [models.dev](https://models.dev). A model on your own computer is recognised there by its name, whatever its file or quantization is called; one models.dev does not list is looked up on Hugging Face, and a fine-tune takes over what is known about the model it was made from. An Azure deployment name identifies no model, so write `deployment=model` in the Deployments field (`my-coder=gpt-5.4`); without it Mokun learns the model from the first answer's `model` field (Chat Completions) and plans the first turn with the conservative default window.

**Per-model limits.** A checked model in Providers has a limits button (sliders icon): context window, max output and "same model as" (the catalog model a custom name stands for). They win over every catalog, except that a smaller window the server actually loaded still caps the context. Empty fields mean automatic. The models.dev data ships as a snapshot (`npm run models-dev:snapshot`), so an offline start still knows hosted models.

**OpenRouter.** "Provider order" pins the upstream hosts (`anthropic, google-vertex`): requests go only to them, in that order, without fallback. Mokun sends a per-chat `session_id` so turns stay on the host with the warm cache, and Claude models get Anthropic prompt caching (`cache_control`) and OpenRouter's `reasoning` object for thinking (the chat's thinking level as `effort`, `none` where Claude can turn thinking off, else the lowest effort). Other hosts get the per-chat cache key where they route on one: OpenAI and Azure `prompt_cache_key` (OpenAI with 24 h retention), Mistral and Together `prompt_cache_key`, xAI `x-grok-conv-id`, Fireworks `x-session-affinity`.

**Anthropic.** On Anthropic's own API (no base URL override) Mokun stores each larger chat image once as a file in the workspace of your API key and refers to it afterwards, instead of sending every image again with each request. The files expire after 30 days and are deleted with the chat; a chat deleted while another provider is selected is cleaned up the next time Anthropic is used. Anyone with a key to that workspace can use these files in requests, and Anthropic's zero-data-retention terms do not cover them. An image that cannot be stored travels inside the request. While a run waits, on a question, a long command or one long answer, Mokun refreshes Anthropic's five-minute prompt cache for up to an hour; each refresh is billed as a cache read and counted in the chat's usage.

**How long an answer may be.** A hosted model may write up to its own output limit, at most 128,000 tokens per answer. OpenRouter and models on your own computer or network keep a smaller budget; "max output" in the per-model limits overrides it.

The main model is chosen only in the composer model picker. It also reads attached images, writes memories, and the document reranker is the bundled Qwen3-Reranker. Sub-agents run on the chat's model.

### Local models

Settings → Providers → **Mokun**. Mokun downloads models from Hugging Face and runs them on this computer, powered by llama.cpp.

- **Start.** Mokun suggests a model that suits the computer; the welcome steps offer the same one. **Why this one?** shows its strength in public tests, its speed, and the space it takes on the drive and in memory.
- **Find models** searches Hugging Face, or takes a pasted link. **Fits …** hides what needs more memory than this computer can give. Pick a version to see its size and how long a conversation can get; a version that is too large can still be downloaded.
- **The list** shows every model with a switch for the composer's model menu. The menu of a model holds **Customize…**, **Show in Finder** and **Delete…**.
- **Use.** Pick the model in the composer. It loads with your first message and leaves the memory after 30 minutes without use, or at once with **Unload**. One model is loaded at a time.
- **Quick start.** Mokun keeps what a model has already read on the drive: its own instructions and the last open conversation. After a restart the first answer then comes in seconds. Incognito chats are left out, and deleting a chat deletes its share. **Folders and engine** shows the size and a **Delete** button.
- **Folders and engine.** New models go to the standard folder `~/.mokun/local-models` or to one you choose, also on another drive. Add as many folders as you like: a GGUF file you put there appears under Models. The models of LM Studio and the Hugging Face tools can be listed too; their files stay where they are. Under **Engine** you can choose another `llama-server` program.
- **Customize…** sets the conversation length with the memory it takes, and under **Expert settings** the rest. **Back to automatic** undoes all of it.
- **It does not start?** The page says why in plain words; **Show log** has the engine's own last lines.

A model with a lock needs the agreement of its publisher first. **Find models** shows the two steps: **Sign in** opens Hugging Face in your browser, and **Open page** leads to the model's page, where you agree to the terms. Your name and email address then go to the publisher. Some publishers approve by hand, which can take a few days; Mokun checks again whenever you come back. All other models need no account. **Folders and engine** shows who is signed in, with a **Sign out** button that deletes the sign-in from this computer.

---

## MCP

The **Connectors** row in the sidebar (general chats and every project) and a project's home → Settings → **Connectors** (that project only). A connector is an app or service Mokun reaches through a Model Context Protocol (MCP) server. The page starts with the catalog of ready-made connectors — vendor-hosted remote MCP servers such as GitLab, Linear, Notion, Supabase or Canva — and lists your custom connectors below, with their connection status and their tools (individual tools can be switched off). **Add custom connector** accepts pasted MCP JSON. Mokun uses an enabled connector on its own when a task needs it; nothing has to be switched on per chat. Connect writes the same `mcp.json` as Add Server, labels the tile **Connected** when that recipe URL is installed, and opens the provider login in the browser when the server supports it. There is no plugin store.

Servers live in `~/Library/Application Support/mokun/mcp.json` (all projects) and `.mokun/mcp.json` in a workspace (this project). When you open a project that brings its own servers or hooks, one dialog lists everything that wants to start: tick what you know and choose **Allow ticked**, **Block unticked** or **Later**. **Later** leaves it all off and asks again the next time you open the project. The dialog also counts what the project brings that starts nothing: sub-agents, commands, skills and deny rules. A name Mokun has built in, such as `context7`, starts Mokun's own version. A blocked server is off in the project's connector list; switch it on there to be asked again. The Claude Desktop / Cursor format is accepted:

```json
{
  "mcpServers": {
    "codegraph": {
      "command": "codegraph",
      "args": ["serve", "--mcp"]
    },
    "remote-example": {
      "url": "https://example.com/mcp"
    }
  }
}
```

MCP tools are hot-reloaded when the config changes — no app restart needed. Every MCP tool call asks for approval unless you chose **Always** for it or a permission rule allows it (`mcp__<server>__<tool>`). Explore sub-agents only get MCP tools that declare themselves read-only.

See [MCP-Integration.md](MCP-Integration.md) for full details.

---

## Memory

Settings → **Memory & search** (general chats) and a project's home → Knowledge (that project). Mokun extracts and stores facts, decisions and conventions from your conversations in a local SQLite database (`~/Library/Application Support/mokun/memories.db`), scoped per project. Projects always have memory; general chats only after you turn on **Use memory in general chats** — Mokun offers this once, the first time it wants to remember something there. Those memories stay apart from your projects, and incognito chats never add to them.

The Memory pane shows:

- The project's memory switches (see [Project panes](#project-panes-this-project))
- All stored memory records with category, topic, content, confidence, tags and timestamp
- Search, per-record **Edit…** / **Delete…**, and **Clear All**

Before each message, the most relevant memories are retrieved (keyword + on-device semantic search) and added to the conversation. You can also ask the agent to "remember this" to store a fact explicitly.

---

## Skills

The **Skills & Plugins** row in the sidebar (every chat) and a project's home → Settings → **Skills** (that project only). Skills are `SKILL.md` packages that bring instructions, references and scripts the agent loads from the skill catalog when a task matches, or that you run as a `/` command.

Mokun discovers skills in:

- `.mokun/skills/`, `skills/`, `.agents/skills/`, `.claude/skills/`, `.cursor/skills/` in your workspace — project-level
- `~/.config/mokun/skills/`, `~/.agents/`, `~/.claude/skills/`, `~/.cursor/skills/` — user-level
- Installed Claude Code plugins

The Skills pane shows all discovered skills with their name and description (no per-skill switch: every skill is available), installs skills from a GitHub URL, a `.skill` / `.zip` file or a folder, browses the registry, and manages Claude Code plugins. The composer's **+ → Skills** invokes a skill for the next message, like typing `/skill-name`.

**Plugins** lists the installed Claude Code plugins and, under **Discover**, those of your marketplaces: Anthropic's official and community lists, the ones Claude Code already knows and the ones you add with **Add marketplace…** (a GitHub address). The lists come from GitHub when you open the page; the plugins are made by third parties and Mokun has not checked them. Search them, or paste the GitHub address of a plugin; an address with several plugins shows them to choose from. **View** shows what a plugin brings (skills, commands, sub-agents, MCP servers, hooks) before anything is installed. Its hooks stay off unless you switch on **Allow hooks**, its MCP servers start only after you trust them. When a newer version exists, the plugin shows an update button that first lists what changes; nothing updates on its own. **Uninstall** is in the plugin's … menu.

---

## Voice

Settings → **Voice**

- **Dictation** — microphone button in the composer; pick the microphone and language in Settings
- **Read aloud** — in an assistant message's actions; Mokun's own on-device speech models speak the text, no cloud service is involved

Read-aloud output device: system default or a specific audio device.

---

## Agents

An **agent** is a saved recipe — instruction, tools, model and when to run — that starts its own chat each time. The app calls the page **Automations**: open it from the sidebar row of that name (Chat tab and Code tab). Mac and Tauri show the same page; see [Features](Features.md#agents-mac-and-tauri) for the file format.

- **Agents page.** The describe field (a model drafts the agent and shows a confirm card with Edit / Create; if that fails it only pre-fills), **Results** (every finished unattended run, newest first; All / Unread / Problems; the sidebar badge counts waiting plus unread; a quiet run, one that answered `[NOTHING_NEW]`, is listed under All only), **Waiting for you** (runs parked on a question, with this time only / always allow / end run), the agent list with last run, next run and a Run now / edit / delete menu, and a template catalog (Work, Documents, Learning, Home, Watchers, On call). Each agent row has a pause switch; **Pause all automations** is in the menu bar / tray. Read-only agents (imported from `.claude/agents` or plugins) open in the editor with a button that copies them into Mokun.
- **Editor.** _When_ (the triggers), _What_ (title, handle, instruction, description, model with a warning for a local server with one or an unknown number of slots), _Allowed_ (the rules the agent may use without you — see below) and _After_ (notify when done, where the file lives: this project or all projects), plus **Test run** (your normal approvals) and **Dry run** (German: **Simulation**; Test run: **Testlauf (echt)**; only side-effect-free tools run; an MCP tool pauses the first time and asks "Simulation: run it for real?" — run or skip, once per tool for this dry run; writes, deletions, memory, process kill and scans are only listed, with a card "This agent needs … Allow all / Review"). _Allowed_ is a structured editor: connections per server (tick individual tools, or allow all tools of the server; what a server says a tool does is shown beside it as information only), folders (Read / Read + write / + Delete, Delete in red and never a default), web, commands and what happens otherwise. **Check now** runs the preflight (model reachable, connectors connected, folders readable); a failed check blocks unattended runs and is shown on the agent row. An **Edit** allow rule no longer covers deleting; Delete is its own level.
- **Triggers.** `@handle` in any chat composer (always on; attachments go along; the message starts a run chat and the current chat shows a "started" notice with a link), a **schedule** (hourly, daily, weekdays, weekly, once, or a cron expression; local time), a **new file in a folder** (optional pattern, optionally including subfolders) and **external start**: the link `mokun://agent/run?name=<handle>&text=<text>` (links ask per project + agent + source + trust digest, so old consents ask once more, can be revoked, and a link with text always asks) or `mokun agent run <name>` in a terminal. Code workspaces get schedules and folders too, and one more: a **pull request** on GitHub (see below). Not yet: mail, webhook, calendar and tool events.
- **Pull requests (Code tab).** Add trigger → **Pull request**. _Run when_ takes any of: a pull request is opened, a check fails, someone comments; _Pull requests_ is everyone's or only yours. Every run is its own chat in its own worktree with the pull request's state, so your folder stays as it is. A run never merges and never rewrites history; comments count only from people who may write to the repository, and what a run answered there itself starts no other. If a check fails again after a run worked on it, Mokun starts no further run for it and says so in the last run's chat. Mokun looks at GitHub through the signed-in `gh` every two minutes while it runs; there is no server and no webhook. The worktree goes when the pull request is merged or closed, unless it holds uncommitted work.
- **Run chats.** Each run is a chat opened with a trigger bubble in place of your message. It appears in the chat list only while it waits, has failed, was started with `@`, or you have opened it; otherwise it is in the agent's run history (the last 50 runs).
- **Unattended behaviour.** A run started by a trigger may use only what the agent's _Allowed_ list names. Anything else pauses the run and asks; answer from **Waiting for you** or the notification (an answer is tied to its ask; an outdated one is reported, not applied). "Always allow" adds the rule to the agent. A second scheduled run of an agent that is still running or waiting is skipped and recorded.
- **Pause.** Pause is stored per user, not in the repo file. While an agent (or all agents) is paused, scheduled slots are skipped and **files that arrive in a watched folder are dropped, not processed on resume**; **resuming never catches up missed runs**. `@`, Run now and test runs still work.
- **Trust.** Any agent, whatever its source, that holds permissions, a script or an unattended trigger shows a **Needs trust** pill and a trust card; Mokun never trusts it for you. Until you trust it, schedule and folder runs do not start, its _Allowed_ rules are not applied and a script does not run. Changing those powers asks again; saving from Mokun's own editor counts as your consent. App-wide agents you made before this rule ask once. The shell refuses commands that name an agent folder, and a folder trigger works only under your home folder (no hidden folders, `Library`, `AppData`).
- **Catch-up.** When Mokun starts or the computer wakes, only the latest missed scheduled run happens, once, and only while it is closer to its own time than to the next regular run; otherwise it is listed as missed. If it cannot start yet (the agent is busy, the model or a connected tool is not reachable yet) Mokun keeps trying with growing gaps until the run is worth less than the next one, and lists it as missed with the reason if it never started. Files that arrive while Mokun is closed are processed the next time it runs.
- **Keep-alive.** With a trigger on, closing the last window keeps Mokun running in the background (menu bar on the Mac, tray icon on Windows and Linux), with a dot while something waits for you. The tray menu lists waiting runs and agents with "Run now" and the next run (the runtime writes this text, so Mac and Tauri match). On Tauri, app-wide agents keep running while a code project is open. In the editor, permission changes go through the runtime, and leaving an unsaved agent editor by any route asks first. "Start at login" is off by default (Tauri: Settings › Background; Mac: "Open Mokun at login" under Settings › Chats & attachments). On a Linux desktop that shows no tray (for example elementary OS or GNOME without the AppIndicator extension) closing the window minimizes it instead, and a one-time notification says Mokun keeps running.
- **Leaving while something runs.** Quitting asks first and names what ends: chats that work or wait for you, commands left in the background, programs in your terminals, model downloads. With nothing running it quits at once. On the Mac, closing the window lets a task or a download go on, and the Dock icon brings the window back; with only commands or terminals left, closing the last window asks. On Windows and Linux closing the last window quits, so it asks there too
- **From a chat.** The session menu's "Make an automation from this chat" opens the editor with the first message as the instruction and the tools that ran without error; save it and it is an agent.

**iPhone.** The companion lists waiting runs (answer them), the results inbox, and agents with Run now and pause. It notifies **only while the app is connected to your Mac** (open, or briefly after you leave it) and announces a run that ended in between when it reconnects; there is no push service.

Both clients have everything above. On the Mac, notifications keep arriving with the window closed, and a waiting run can be answered from the notification itself.

---

## Chat projects (Chat mode)

The **Projects** section of the sidebar lists every chat project with its chats; its **+** (or **New project…**) adds one, and a project's row opens its home. Each project has:

- Name, icon, colour, summary and persistent **instructions**
- Attached **documents** and read-only **folder paths** indexed for context
- Scoped **sessions** sharing project memory

Open a project to start or continue conversations in that scope. Files a chat creates can be promoted to the project **library** from the inspector's Overview.

**Delete everything** requires a running runtime. It removes the project's live memories, sessions and managed folder. The project stays in the list until cleanup succeeds; a failed attempt can have removed some data, and retry finishes the remaining cleanup. Stop an active turn before deleting its project. Mokun Chat (the shared chat space) and the last remaining project cannot be deleted.

---

## Design

The **Design** tab is for making and refining visual work: websites, decks, motion pages, mockups and boards. It runs on the same runtime as Chat, so a design has chats, models and approvals like a chat project, but no memory of its own. Switch to it with the **Design** button or **⌘3**. Returning to the tab reopens the design you left, and the sidebar is open the first time you visit (on Tauri the sidebar choice is remembered for the session only).

### Overview and sidebar

The overview ("What should we create?") has three tabs: **Designs**, **Design systems** and **Templates**. Describe what you want or pick a starting point, and the first page appears beside the chat while it is written. Three steps show how far it is (**Getting ready**, **Building the page** or **Changing the page**, **Checking it**), with what Mokun does right now and the time so far; once the page is up they move into a slim strip above it. Designs can be starred (starred ones come first), renamed, duplicated and deleted.

Designs live in **projects**: a project groups designs that share a design system and its sources. The sidebar lists the projects with their designs, and **Loose designs** below them. **New design** starts one; a design moves to another project from its menu. Deleting a project keeps its designs as loose designs. A chat project in the Chat tab is a different thing: it holds chats and files, not designs.

### The preview bar

An open design shows its pages in a native preview under one bar. In order: **Undo** and **Redo**, the **page field** (the variant menu: the design's pages, **Board**, **Combine with…**, **Second version…**, **Compare with…**), the mode switch (**Edit page** / **Comment** / **Try it**), the device control (**Fit window**, **Phone**, **Tablet**, **Desktop**; not for decks, documents and other fixed canvases), the zoom menu, **Present**, and **Export** as the one filled button; **⋯** holds Notes (decks), adding the page to the library, the two ways to keep working and Reload, and the right edge has the fill-the-pane button and the page panel. Edit, Export and Present wait until the first page is written. In narrow windows the mode labels drop first, then the button labels, then the device choices move into the zoom menu, then Present and zoom fold into **⋯**.

**Export** saves the page as a file, each format saying what it is for: PDF, image, a single HTML file, a folder as ZIP, PowerPoint for a deck, and video or GIF for pages that move.

**Keep working in Mokun** (in **⋯**): **In a chat project…** adds a copy of the design to a chat project's library (adding it again replaces the copy); when it is done, **Show Page** takes you to the Chat tab with that page open in the Canvas. **Have it built as an app…** asks for a code folder, writes the design, its design system and a `HANDOFF.md` into it, then switches to the Code tab on that folder with the request ready in the composer.

Choosing a page under **Combine with…** asks first; **Combine** then makes a new page out of the two, and both stay as they are.

**Second version…** asks what should be different (**Layout**, **Colors**, **Type** or **Surprise me**) and writes another version while the page you see stays. **Compare with…**, or **Compare** on the notice that the new version is ready, shows two pages side by side that scroll and turn slides together; **Continue with this one** picks one, and nothing is deleted.

### Selecting and changing an element

In **Edit page** mode a click on the page selects an element (Shift-click collects several) and a bar follows it with a **Change it with one sentence** field and **Ask Mokun**; **Apply** changes the selection. The sentence is answered without a full turn, and Mokun falls back to a normal chat turn when it cannot. **Comment** mode places a note instead (see _Comments_); **Try it** lets the page react to clicks as it would in a browser.

When the page holds other elements like the selected one, **Apply changes to** in the **Change** tab sends your style changes to **Only this one** or to all of them, outlined on the page; elements set differently keep their own look.

### Page panel, controls and versions

The **Page** panel holds the page's own colors and sizes and the design system the design follows; a new design system applies from the next change on. A page that declares its own controls shows them in the same panel. The **History** panel lists the page's versions: **Show** one to look at it, **Restore** to go back. **Undo** and **Redo** in the bar step through the changes of the shown page, yours and the model's alike, and wait while the chat is running. Leaving the tab or switching designs with an unsaved edit asks first.

### Present

**Present** shows the page full screen; **Present all variants** steps through the variants with ← →. A deck turns its slides with ← → and has a presenter view with the speaker notes. On the Mac, Present opens its own window; on Tauri it opens inside the preview.

A deck page has its slide strip beside the page: a click goes to the slide, and dragging a slide onto another (or Move up / Move down, Alt+↑ / Alt+↓ on Tauri) reorders it. Each move is one saved, undoable change.

### Board

The variant menu's **Board** shows the design's pages together on one whiteboard. A page can be kept off the board; the board says how many pages no longer exist or did not fit. A design opens where its content says: one deck on its slides (strip on the left), one page large, one film with its timeline, and a website of several pages, several variants or several different things on the board (the runtime names each folder's kind in the preview listing; both clients read the same table). Double-click a page to zoom into it: the live page grows out of its tile over the board, which stays where it was underneath; it grows once the page has painted, with the tile's picture standing in until then, and the page is not reloaded by zooming in and out again. The path at the top ("‹ Design › Page") and **Esc** zoom back out to the board with its position and selection unchanged; the path also opens the board from a design's preview. While a page is zoomed into it owns the mouse and the keys; with reduced motion the zoom is a cross-fade. Arrows between pages are the design's flows: draw one from a tile's edge dot to another tile; for a website the board draws a dashed, quiet arrow for every real link between its pages, kept true to the links (touch one, or draw the same pair, and it is yours). **Present all variants** starts at the shown page and follows the arrows, then goes on at the next tile in reading order.

### Comments

**Comment** mode places a note on an element (on a deck or a motion page it also remembers the slide or the second). Notes stay with the page. **Ask Mokun to change** (Return) saves the comment and sends it as a request; **Save as note** only keeps it with the page's comments; **Ask in chat** references the element in your next message instead; **Hand N notes to Mokun** sends every open note to the chat as one message, each with its element attached; **Send this comment to Mokun** (or **again**) sends one. The Canvas of a chat page has the same comments and versions; a code mockup has comments and versions only. A code mockup's **…** menu also has **Compare with the running app**: give the address of the running route (for example `http://localhost:5173/pricing`, or pick one used before in this workspace) and Mokun shows the mockup and the app side by side at the Canvas's device, with what differs in plain words. A host that is not on your computer is asked about first; nothing on the page changes.

### Moving a page between surfaces

A page made in a chat, or a mockup in Code mode, can be refined in Design with **Open in Design**: in the Canvas header, on a file card, in the inspector, and in Code mode on an HTML row of the file explorer. One dialog asks which project it goes into (or **New project…**), and nothing happens until you confirm. If the page already came from a design, Mokun says so and offers **Open the existing design** or **Create another**. The new design's first chat starts on the copy.

Every move between surfaces (Open in Design, **In a chat project…**, **Have it built as an app…**) makes a copy. Changes on one side do not reach the other by themselves, and comments and version history stay behind. A copy's chip says where it came from; when the other side has a newer version it reads **Newer version in … · View**, and View opens a sheet: with no overlap, **Take over** / **Not now**; when both sides changed the same element it asks **Which version do you want to keep?** (**From …**, **Yours**, **Keep both**, and **Details per element** to decide one at a time). What you choose becomes a new version of the page that **Undo** takes back; **Keep both** also opens the other side's page as a variant. The chip's menu has **Show the original** and **Disconnect**.

---

## Companion app

Settings → **Companion app** starts a second runtime that the iPhone app connects to.

- The card shows the status, the Mac's LAN / network addresses, a one-time pairing QR code, the paired devices with **Revoke**, and recent connections
- Default port **8790** (editable while stopped); HTTPS with a pinned certificate and a per-device token on every request
- **Allow connections from other devices** widens the listener from `127.0.0.1` to all interfaces — required to pair a phone (changing it restarts the companion)
- **Allow code chats from your phone** lets the phone open and write in your repos' code chats (on by default). While it is off, the phone does not list, read, search or export them, and the phone apps remove the copies they had stored
- Quitting the Mac app stops the companion; the toggle brings it back on the next launch

The phone lists your designs (drawer → **Designs**) to look at and comment on: pick a page or variant, pinch to zoom, swipe through a deck's slides, and send a comment about the whole page to Mokun. Changing or sharing a design stays on the computer.

Full walkthrough and threat model: [Companion app setup](ios-companion-setup.md). iOS project: `packages/ios-gui/`.

---

## DocSync

Project settings → **Memory & search** → **DocSync** (Code mode). Syncs **version-pinned offline documentation** for your dependencies (React, Next.js, TypeScript built in, plus custom sources). The agent uses `search_docs` before web search for libraries you've synced.

Use **Sync Now** in the pane or `mokun docs sync` on the command line. Custom sources: `.mokun/docs/sources.json`.

See [Knowledge Systems — DocSync](Knowledge-Systems.md#docsync).

---

## Keyboard shortcuts

App shortcuts are remappable in Settings → **Keyboard** (Help → **Keyboard shortcuts…**); system edit shortcuts stay fixed.

| Shortcut             | Action                                                                        |
| -------------------- | ----------------------------------------------------------------------------- |
| **Return**           | Send message                                                                  |
| **Shift+Return**     | New line in the composer                                                      |
| **⌘,**               | Settings                                                                      |
| **⌘N**               | New chat                                                                      |
| **⇧⌘N**              | New incognito chat                                                            |
| **⌘O**               | Open folder                                                                   |
| **⌘K**               | Search                                                                        |
| **⌘L**               | Focus composer; from the code editor with the selected lines                  |
| **⇧⌘M**              | Choose a model and its thinking level                                         |
| **⌘.**               | Stop generation                                                               |
| **⌘F**               | Find in the open thread                                                       |
| **↑ / ↓**            | Earlier sent messages, in an empty composer                                   |
| **Page Up / Down**   | Scroll the chat; **Home / End** go to its start and end in an empty composer  |
| **⌘⇧F**              | Find in chats; in Code mode, search in files                                  |
| **⌘P**               | Go to File (Code mode)                                                        |
| **⌘W**               | Close the open file in the editor; with none open, the window                 |
| **⌘`**               | Show / hide terminal (Code mode)                                              |
| **⇧⌘D**              | Show / hide the changes beside the chat (Code mode)                           |
| **⌃⌘S**              | Toggle sidebar                                                                |
| **⌥⌘I**              | Toggle inspector                                                              |
| **⌘1 / ⌘2 / ⌘3**     | Switch to Code / Chat / Design (View menu)                                    |
| **⇧⌘1**              | Go to chat (close Settings or a project's home)                               |
| **Return / A / Esc** | Allow / Always / Deny on the approval card                                    |
| **Esc**              | Dismiss autocomplete, end an edit, then stop the run; exit Canvas full screen |
| **⇧Tab**             | Next approval mode (in the message field)                                     |

### Design viewers

One table for the four places a design page is shown: the **Design preview** (Design tab), the chat **Canvas** page view, **Present** (with the presenter view for a deck) and the **board** (all variants on the whiteboard editor). The page agent (`design-preview-agent`) reads the keys typed into the page itself, the pane reads the ones typed on its chrome; both use the same chord tables (`zoomKeyOf` in the agent protocol, `APP_SHORTCUTS` / `historyKeyOf`), so a key means the same step wherever the focus is. ⌘ is Ctrl on Windows and Linux.

| Key              | Design preview                                                                                                                                                          | Canvas page view                                                                           | Present / presenter view                                                                                                    | Board                                                                                                    |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| **⌘Z / ⇧⌘Z**     | Undo / redo the shown page's history (Windows also Ctrl+Y); not in a text field                                                                                         | Same, while the Canvas is the visible companion (chat surface)                             | Tauri: as in the preview. Mac: Present is its own window, no history                                                        | The board editor's own; never the page behind it (a page zoomed into from the board has its own history) |
| **⌘+ / ⌘− / ⌘0** | Zoom in / out / 100 %; **⌘9** fits the pane                                                                                                                             | Same                                                                                       | Tauri: as in the preview (inside the frame). Mac: none                                                                      | The editor's own (⌘= / ⌘− zoom, ⌘0 100 %, ⌘1 fit)                                                        |
| **← / →**        | The page's own (scroll, a deck turns its slides when the page has the focus)                                                                                            | Same; the slide bar under a deck has Previous / Next                                       | Previous / next variant; a deck with no other variant, and the presenter view, turn the slides (also Space, Page Up / Down) | Nudges the selection                                                                                     |
| **Esc**          | One layer at a time: Present, select mode or card, Fine-tune, History, then (over the board) the zoom back to the board, then the board; then leaves the expanded state | A select mode or its card, History; then leaves the expanded state, then closes the Canvas | Leaves the presenter view, then ends Present                                                                                | The editor's current layer; with none left, closes the board                                             |

Where focus matters. On Tauri the frame keeps its keys, so Esc and the zoom chords typed into the page reach the host as page-agent messages (a `postMessage` from the frame); that is why they still work after a click into the page. Esc typed into the page ends Present and leaves the expanded state but never closes the Canvas (the page may use the key). On Tauri the zoom chords also work on the pane's own chrome (toolbar, bar) but not elsewhere in the window. On Mac the page agent reports the same Esc (`escape` with no mode on) and the pane closes its layers from it (Design preview: select card or mode, floating card, over the board the zoom back to it and then the board, then the expanded state; Canvas: select mode or comment card, floating card, then the expanded state, never the Canvas); while the page has the focus the pane's own Escape stays out of it, so one key closes one layer. On Mac ⌘+ / ⌘− / ⌘0 are the View menu's **text size** commands and **Fit** (⌘9) is the page's alone; ⌘Z / ⇧⌘Z are the Edit menu's Undo / Redo. All of them ask `DesignViewerFocus` first: a viewer is in focus when its page has the first responder or the last click landed on its pane (chrome included) and no text field is being edited, and then the commands zoom that page or step its history (the same gates: nothing to step, chat running, earlier version shown); in a text field, the chat or any other pane they stay the menu's own (chat text size, the field's undo). Present (its own window) and the board are not viewers on Mac.

---

## Browser extension

By default Mokun browses in its own browser pane. When an answer changed your project's files, the pane loads your own page again by itself, unless you have typed something into it or its dev server already updates it. The pane's device button shows the page as a phone, a tablet or a desktop; **Fit window** goes back to the pane's own size. To let it work in tabs of your own Chrome, Edge or Brave, with the sign-ins you already have:

1. Install [Mokun from the Chrome Web Store](https://chromewebstore.google.com/detail/mokun/khnpkbmlkeehkgmfbpclkmdommbjkpnn). It needs Mokun 1.0.1 or newer.
2. Start a new chat and say that Mokun should use your own browser. With the extension in several browsers, name the one you mean ("in Edge").
3. Your browser opens a page of the extension. Choose the tabs Mokun may use and allow the connection.

Mokun's tabs sit in an orange tab group named Mokun (Mokun Code in Code mode, with a number when several chats are connected); drag a tab in or out (or right-click it and add it to the group) to give it or take it back. The group starts with a tab of Mokun's own; a grey group is left over from an ended connection. The browser's own pages (settings, new tab) and its extension store cannot be shared. Mokun never loads another page over a tab you shared. Press **Disconnect** on the extension's Connections page to stop it: the running task does not connect again, and the next one asks you first. Tick "Let Mokun connect without asking from now on" to skip the question next time, and revoke that on the extension's Connections page. Allowing a connection gives Mokun access to the whole browser profile, including signed-in sessions and cookies, so allow only connections you started. Details: [extension privacy policy](https://mokun.app/extension-privacy.html).

---

## In the terminal

Type `mokun` in a project folder and Code mode opens there, with the same models, chats, skills, connectors and settings as the app. Both can have the project open at once: a permission question in a chat both show can be answered in either. Chat mode and Design are only in the app.

**Setup.** On Windows and Linux the command comes with the app. On a Mac, turn on the `mokun` command in Settings → **General** (or in the welcome flow); macOS asks for your password once. Open a new terminal window if it is not found right away.

| Command                       | What it does                                          |
| ----------------------------- | ----------------------------------------------------- |
| `mokun`, `mokun <folder>`     | Work in this folder, or in the one named              |
| `mokun -c`, `mokun -r <chat>` | Open the last chat of the project, or one by its id   |
| `mokun -m <model>`            | Model for this chat                                   |
| `mokun --mode <mode>`         | Start in `ask`, `accept-edits`, `full-auto` or `plan` |
| `mokun --prompt "…"`          | Send this as the first message                        |
| `mokun -p "…"`                | Answer once without a screen and exit, for scripts    |

**Keys.** Return sends (queued while a run works), Ctrl+J starts a new line, Esc stops the run or closes a box, Shift+Tab changes the approval mode, Ctrl+P lists every command, Ctrl+S the chats, Ctrl+T the settings, Ctrl+O expands steps and thinking, Ctrl+B shows or hides the sidebar, Ctrl+V adds a picture or files from the clipboard, and Ctrl+C twice quits. Type `/` for commands, `@` to add a file of the project and `!` to run a command yourself; once it is done, Return adds its output to your message. Text you type while its box is open goes to the input, and a command that still runs goes on. `/find` finds text in this chat. Arrow up brings back earlier messages, also after a restart. `/help` shows them all.

**Commands, plans and quitting.** `/tasks` lists the command the answer waits for and those running beside the chat; Ctrl+D stops the highlighted one, and the answer goes on without it. Under a finished plan stand its steps: Space unticks one, and **Approve** leaves it out. The first Ctrl+C names the chats and commands that go on after you quit.

**A question that was closed.** Esc on a permission question only closes the box: the run keeps waiting, and `/answer` brings the question back. If you were typing when it appeared, just go on: the text lands in the input, and the question returns once the input is empty.

**Colors.** They are worked out from your terminal's own background and text color, so they fit light and dark themes.

**In herdr.** Run `mokun` in a pane of [herdr](https://herdr.dev), the multiplexer for coding agents, and herdr shows whether the chat works, waits for your answer or is ready. After a restart herdr can open the same chat again (herdr 0.9.2 or later). There is nothing to set up.

---

## Connection status

The dot in the Design tab's sidebar header shows the connection to the runtime:

- 🟢 **Green** — connected
- 🟠 **Accent** — connecting or reconnecting

---

## Right inspector

Click the inspector button or press **⌥⌘I** to open the right inspector column (320 pt by default, resizable).

**Code mode:** **Files** (explorer: new file/folder, rename, duplicate, delete with Undo, Reveal in Finder, Mention in Chat), **Uncommitted files** (when the folder is a git repo; a click shows the file in the **Changes** column beside the chat, and the button **Commits** opens the branch's commits there) and **Run log**. The bottom **Terminal** drawer is the interactive PTY (tabbed). Its tabs, each named after its project folder, and their shells stay open across project and mode switches, and a project is not put to sleep while you use a terminal in it. Select text in it and **Add to chat** appears right below (also in the menu of a right-click on the selection, except on Windows, where a right-click copies): the text waits as an attachment in the composer until you send. The editor shows CSV and TSV files as a table and Jupyter notebooks with their output and pictures, each with a switch to the code; PDF, Office, audio and video files open in the same viewers as in the Canvas. For a selection in the code editor, **Add to chat** (in **Editor actions**, on the Mac also in the right-click menu) puts the file and its lines into the message, as in `@src/app.ts:12-18`. The inspector Run log lists the commands the agent runs in the background; a click on one shows what it printed.

**Chat mode:**

- **Overview** — the chat's plan progress, the files it created or you uploaded (including skill output), the project library, and the web sources it read
- **Run log** — when a working folder is set or the transcript has `shell_*` rows. Not a PTY.
- **Canvas** — a dedicated column between chat and the inspector (sidebar · chat · canvas · inspector). Opens from the Overview, a chat file card, or when a new HTML artifact is created. Close returns to the normal layout; **Fill the window** (View menu; **Show the chat** to undo) fills the middle (chat hidden, inspector stays; Esc exits). Too-narrow windows expand automatically. The canvas is a floating card whose header lines up with the inspector's: file name with a switcher when the chat has several canvases, then the page's own bar: Preview ↔ Source, **Select an element**, mobile width and zoom, **Export** (the page as PDF, PNG or HTML) and **Open in Design** as its main button; Present, Changes, Review and Reload fold into **⋯** in narrow columns. **Open in Design** shows for any HTML page Mokun can copy into a design, a code mockup included. In Code mode the same Canvas shows a repo page or a mockup from `.mokun/mockups/`; a mockup exports as PDF, PNG or HTML (no zip or deck formats). Open in window is Mac-only.

---

## Related

- [Features.md](Features.md) — complete feature and tool catalog
- [Architecture.md](Architecture.md) — how the Swift app communicates with the Node.js runtime
- [MCP-Integration.md](MCP-Integration.md) — setting up MCP servers
- [Agent-Loop.md](Agent-Loop.md) — how the agent orchestration works
- [Development.md](Development.md) — building and modifying the app
