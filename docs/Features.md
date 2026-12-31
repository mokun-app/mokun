# Feature Catalog

Reference of what Mokun ships today. Use this page to see what exists beyond the README summary. Detailed guides are linked in each section.

---

## Surfaces

Mokun has three app surfaces: Code and Chat (selected at launch or via the welcome screen) and Design, a client tab over the chat runtime. ⌘1 / ⌘2 / ⌘3 switch between them:

| Surface       | Workspace                        | Primary use                                                                                           |
| ------------- | -------------------------------- | ----------------------------------------------------------------------------------------------------- |
| **Code mode** | Required — opens a repo folder   | Autonomous coding agent: read, edit, shell, git, verify                                               |
| **Chat mode** | Optional — uses chat storage     | Thinking, writing, research, documents, HTML artifacts — no repo required                             |
| **Design**    | None — designs are chat projects | Websites, decks, motion pages and boards: preview, element edits, comments, versions, Present, Export |

**Code mode** exposes: file explorer + code editor with quick open, terminal drawer, right inspector (Files / Uncommitted files when the folder is a git repo / Run log), the branch's commits in the Changes column (search, ask about one, undo one in a new commit), checkpoint restore on messages, coding tool surface (read/edit/shell/git/verify; HTML artifacts and Office files are chat-mode), project-scoped MCP.

**Chat mode** exposes: chat projects, a working folder per chat, regenerate (last turn), edit and fork from earlier turns, Find in thread, session export, inspector (Overview — plan progress, created and uploaded files, cited sources — plus Run log when a working folder is attached or the chat ran shell commands), a Canvas column beside chat for live HTML artifacts, artifact creation, document attachments, project knowledge — without code-tool noise.

**Design** exposes: designs grouped in projects that share a design system, the steps of a page while it is made, a live preview bar (variants, a second version, comparing two side by side, select, comments, controls, device, undo, Present, Notes) with Export as its one primary action (the page as a file), Keep working in Mokun in its overflow (a chat project or a code folder), a selection card (Change / Comment, for one element or all alike), the page panel and history, a board of all pages, and Open in Design from the chat Canvas, file cards and code mockups. Every move between surfaces is a copy. See [GUI Guide — Design](GUI-Guide.md#design).

All surfaces share thinking controls from the live model catalog (composer + Settings) and the Skills / MCP composer pickers. Several chats run at once in one runtime: switching chats focuses, it never cancels a running one.

Clients: the macOS app (`packages/swift-gui`), an iPhone companion (`packages/ios-gui`), and a Windows / Linux desktop client (`apps/tauri-gui`; it follows the Mac app) and a terminal client for Code mode (`apps/tui`), over the same runtime.

See [GUI Guide — layout](GUI-Guide.md#layout) and `packages/swift-gui/Mokun/App/SurfaceModeCapabilities.swift`.

---

## Code agent (Code surface)

Code mode runs **one autonomous agent (Mokun)** — reads, edits, verifies in one loop; there is no mode picker. Review/audit intent is detected per message (`RunGoal` `change` \| `investigate`) and corrected by the model with `request_run_goal`.

| Role     | ID     | Model source                                              |
| -------- | ------ | --------------------------------------------------------- |
| **Main** | `main` | Composer model picker only (`defaultModel` + `provider`). |

The main model also reads every image — there is no separate vision model.

---

## Composer slash commands

Type `/` in the composer. Built-in commands (from `packages/runtime/src/agent/commands.ts`) inject an intent block into the message — they steer the agent, they do not route to a different agent. Only `/compact` (and the unlisted `/clear`) run a harness action directly.

| Command       | Category | Purpose                                                                                              |
| ------------- | -------- | ---------------------------------------------------------------------------------------------------- |
| `/compact`    | Session  | Summarize older context into a bridge now                                                            |
| `/goal`       | Session  | Do not stop to ask until the task is finished                                                        |
| `/dashboard`  | Create   | KPI / analytics HTML artifact                                                                        |
| `/planner`    | Create   | Itinerary, schedule, route planner artifact                                                          |
| `/tracker`    | Create   | Habits, fitness, progress tracker artifact                                                           |
| `/whiteboard` | Create   | Frames, notes, shapes and diagrams you can drag and edit                                             |
| `/widget`     | Create   | Compact inline table/cards/checklist in chat                                                         |
| `/table`      | Analyze  | Structured comparison table (inline widget)                                                          |
| `/artifact`   | Create   | General HTML app                                                                                     |
| `/prototype`  | Create   | Interactive prototype / design demo (`artifact`)                                                     |
| `/report`     | Create   | Designed report page (researched or from your text)                                                  |
| `/research`   | Analyze  | Web research + synthesis (a report ends as a page)                                                   |
| `/compare`    | Analyze  | Criteria / tradeoffs                                                                                 |
| `/summarize`  | Analyze  | Condense context                                                                                     |
| `/explain`    | Analyze  | Explain code or concepts                                                                             |
| `/plan`       | Analyze  | Execution plan                                                                                       |
| `/handoff`    | Analyze  | Continuation summary                                                                                 |
| `/review`     | Code     | Findings ranked P0 to P3 with confidence, and a verdict; large diffs go to parallel sub-agents       |
| `/debug`      | Code     | Evidence-first debugging                                                                             |
| `/fix`        | Code     | Narrow bug fix + verify                                                                              |
| `/test`       | Code     | Run or add tests                                                                                     |
| `/verify`     | Code     | End-to-end verification                                                                              |
| `/refactor`   | Code     | Structure without behavior change                                                                    |
| `/security`   | Code     | Security inspection                                                                                  |
| `/commit`     | Code     | Splits the changes into self-contained commits and makes them; asks once if your repo runs its hooks |
| `/init`       | Code     | Write or update the project's AGENTS.md                                                              |

`Code` commands appear only in code mode. The same palette also lists installed skills, your own command files, commands of enabled Claude plugins and MCP prompts as `/mcp__<server>__<prompt>`.

### Your own slash commands

A Markdown file is a command: its name without `.md` is what you type after `/`, its text is the message that is sent. `.mokun/commands/changelog.md` makes `/changelog`:

```markdown
---
description: Draft the changelog of a version
argument-hint: <version>
---

Write the changelog for version $1 from the commits since the last tag.
Keep it under ten lines. Extra wishes: $ARGUMENTS
```

- **Where:** `.mokun/commands/` in the project, or `commands/` in Mokun's own folder for every project (macOS `~/Library/Application Support/mokun/`, Linux `~/.config/mokun/`, Windows `%APPDATA%\mokun\`); on the same name the project's file wins. `.claude/commands/` in the project and in your home folder is read too.
- **Arguments:** `$ARGUMENTS` is everything typed after the command, `$1` to `$9` are its single words. A file without any of these gets the typed text added at the end.
- **Frontmatter** is optional: `description` is the line in the palette (else the first line of the text), `argument-hint` shows what to type.
- **Names** use letters, digits, `.`, `_` and `-`. Built-in commands and skills keep their names: a file called `review.md` does not replace `/review`.
- The text is sent as written: Claude Code's `` !`command` `` and `@file` are not expanded.

Mokun also **infers** the artifact type from prose (dashboard vs planner vs tracker vs widget) when you don't use an explicit slash command.

---

## Workspace & editing tools

Code mode cold-pins its whole tool set; consolidated "frontdoor" tools replace older single-purpose tools (`workspace_navigate`, `git`, `shell_task`, `workplan`, `workspace_verify_project`).

### Read / search / navigate

| Tool                             | Purpose                                                                                                                           |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `workspace_read`                 | File contents with line numbers; multi-path; views `full` / `excerpt` / `skeleton` / `reduce`; optional anchors; documents by ref |
| `workspace_search`               | Ripgrep search, plus text inside documents                                                                                        |
| `workspace_navigate`             | `mode` = `knowledge` / `references` / `symbol` / `structural` / `diagnostics` / `type` (LSP hover)                                |
| `scip_index_workspace`           | Build a precise code index for references                                                                                         |
| `workspace_pwd` / `workspace_ls` | Directory listing; `pattern` finds files by glob                                                                                  |

### Write / edit

| Tool                                    | Purpose                                                                                                                                                                                          |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `workspace_create` / `workspace_append` | Create or overwrite a file; build large files in chunks (~250 lines)                                                                                                                             |
| `workspace_replace`                     | Exact-match replace after a read                                                                                                                                                                 |
| `workspace_edit_anchored`               | Anchor-based edits after an `include_anchors` read (recovery path)                                                                                                                               |
| `workspace_replace_symbol`              | Replace whole symbol bodies via AST                                                                                                                                                              |
| `workspace_rename_symbol`               | Rename symbol across paths                                                                                                                                                                       |
| `workspace_delete` / `workspace_move`   | Delete or move files; a move can rewrite the imports that name the old path (`update_imports`, language server)                                                                                  |
| `notebook_edit`                         | Edit Jupyter (.ipynb) cells by id/index: replace, insert, delete, retype                                                                                                                         |
| `debug_program`                         | Run a Python, Go or compiled program under a real debugger: breakpoints (with conditions), stepping, variables, expressions. Go and compiled programs start outside the sandbox after a question |
| `workspace_revert`                      | Revert the agent's own writes from the current submit (conflict-checked)                                                                                                                         |

**Adaptive edit policy:** repeated precision-edit failures steer whole-file or symbol-edit recovery. Precision-edit schemas stay on the code surface for every serving class; the handler/guard returns the structured remedy instead of shrinking the frozen tool block.

**Post-edit diagnostics:** JSON parse, TS transpile, `node --check`, Python `ast.parse`, plus language-server diagnostics when an LSP server is available — appended to tool results automatically.

**Code repair session:** compiler-grounded stall detection, automatic rollback of writes that make diagnostics worse, best-known-good tracking after writes.

### Git

`git` — one tool with `action` = `status` / `diff` / `log` / `commit` / `push` / `pr_review`; branches, stash, worktrees and plain staging go through the shell. `status` / `diff` / `log` run in the shell sandbox without a prompt; `commit {message, paths?}` (stages exactly `paths`, then commits only them) or `commit {commits: [{message, paths}]}` (several in order after one approval, checked as a whole before the first one: `tools/git/git-commit-series.ts`), `push` and `pr_review create` run on the host after the permission plane approved them (the keychain, ssh keys and `gh` login live there), and refuse without a permission channel. `pr_review` works on GitHub through `gh` (default: the current branch's PR): `fetch_comments`, `create {title, body, base?, draft?}` (asks like a push), `checks` (CI state) and `ci_logs` (failed Actions logs, tail-capped) — `tools/git/git-pr-tools.ts`.

**Git strip** (code mode, clients): one bar above the composer with repo, branch, uncommitted `+/−` lines, the branch's PR and its CI state, and a split button (Create PR · Create draft PR · Commit · Commit and push · Fix CI · View PR). The runtime owns the data (`gitStrip` wire scalar, `ipc/workspace-git-strip.ts`: git on workspace changes / focus / run activity, `gh` polled every 20 s while checks run, 2 min otherwise) and the wording of each button (`runGitStripAction` → `ipc/git-strip-actions.ts`, submitted like a typed message).

**Pull request care** (code mode): **Look after it** on the strip has the chat look after its open pull request until it is merged or closed (`setPullRequestCare`, `agent/pull-request-care/`). The code runtime reads GitHub through `gh` at the strip's pace, with no server and no webhook, so it works only while Mokun runs; a project with such a chat keeps its runtime. Failed checks and new review comments become a request in that chat, shown as an event line (`StoreMessage.pullRequestNews`); a busy chat is told once it is idle. Only comments of people who may write to the repository count, and their text is outside content. A push asks, with a lasting answer for that branch (`permission-push-ask.ts`). A check that fails again after its fix waits for the user; that and "ready to merge" notify. It never merges and never rewrites history.

### Shell (background tasks)

| Tool          | Purpose                                                                          |
| ------------- | -------------------------------------------------------------------------------- |
| `shell_exec`  | Run command (quick wait or background)                                           |
| `shell_start` | Start persistent background task                                                 |
| `shell_task`  | Manage a background task: `action` = `read` / `wait` / `stdin` / `kill` / `list` |

`read_terminal` (code mode) reads what the user ran and saw in the terminal drawer — read-only, most recently active terminals first, the rendered screen text (colors, redraws and erased lines applied; what a full-screen program such as vim or less drew is left out, and the result says when one is still open; `handlers/shell/user-terminal-read.ts`, `terminal-text.ts`). `shell_task` never lists, reads, types into or kills those shells, and no tool writes to the terminal.

Shell commands run in an OS sandbox when available (macOS Seatbelt, Linux bubblewrap, Windows sandbox runtime), offline by default; package downloads are asked about once per project and then go through a proxy to the registries; on macOS sandboxed commands may run local servers (Settings › Shell & security › Local servers, on by default) so the agent can start a dev server and test it in the browser pane. The **terminal drawer** (Code mode; Mac and Linux/Windows) is a real terminal: each tab is the user's own login shell on a PTY (`$SHELL -l`, UTF-8, `TERM=xterm-256color`), started in the workspace and **outside** the agent sandbox, so `cd`, environment, `git push`, `npm install`, Ctrl-C, tab completion, vim and htop behave as in any terminal; it has no timeout and ends when the user exits it, closes the tab or the runtime quits. The Mac app draws it with SwiftTerm, the Tauri client with xterm.js; the drawer keeps its shells when it is closed and reopened. The inspector **Run log** shows the model's background tasks live. A task the model holds in the background (`shell_start`, or a `shell_exec` that outlived its wait) keeps running across turns, Stop and chat switches, like a dev server in a terminal; it ends when the model or user kills it, the conversation is deleted, its worktree is discarded or the runtime quits. Stop kills only the commands the run is still waiting on. Shell writes are captured in checkpoints like tool writes, so Undo and checkpoint restore cover them.

---

## Verification & quality

See **[Verification Harness](Verification-Harness.md)** for the full reference.

Model-facing tools: `workspace_verify_project` (typecheck, lint, tests, package audit; optional `checks` — consistency, contract, quality, perf, integration, asset integration, web smoke, package security) and `workspace_browser_verify` (builtin Playwright).

**Harness automation:** `[AUTO VERIFY]` after every write batch, again at 2 and 5 changed files, and at Done; Done checks (compile floor + affected tests) hold Done only for failures this run caused; behavioral recipes for HTML pages report what they saw; `.mokun/regressions.json` regression ledger; Heuristic scans report as notes, they never block; `workspace_verify_project` succeeds on fact checks only.

---

## Web & downloads

| Tool            | Purpose                                                                                  |
| --------------- | ---------------------------------------------------------------------------------------- |
| `web_search`    | Search (DuckDuckGo default; Brave / SearXNG optional; keyless Exa in the fallback chain) |
| `web_fetch`     | Fetch URL → markdown; `mode` = `fetch` / `collect` (multi-page research) / `scrape`      |
| `deep_research` | Multi-round research with a reading list, claims ↔ sources and a report                  |
| `download_file` | Download binary/archive to workspace                                                     |
| `web_monitor`   | Chat only: snapshot a page and report whether it changed since the last call (on demand) |

**SSRF guard** on fetch URLs. **Web content digester** reads long pages against a goal. See [Web Engines](Web-Engines.md).

---

## Artifacts (Chat mode)

Persistent HTML experiences and Office files under the chat's `artifacts/` folder (promotable to the project `library/`). Code mode builds with workspace writers and `workspace_browser_verify` instead.

| Tool                         | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `artifact`                   | One tool, `action` create / list / read / update / patch / validate: general standalone HTML — also dashboards, trackers and planners, hand-written after `get_artifact_craft` and checked with `workspace_browser_verify`; patch = exact string replacements, validate = static QA of an artifact (HTML, Office, PDF)                                                                                                                                                                                                                                                           |
| `create_whiteboard_artifact` | Editable whiteboard: frames, notes, shapes, connectors, mind maps (the same board editor in the Canvas and as a standalone file)                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `create_inline_widget`       | Native chat widgets (table, cards, checklist, metric strip, timeline, image gallery, chart); `replies` / `items[].reply` make a widget answerable — a click sends that text as the user's next message (`chooseInlineWidgetReply`, once per widget)                                                                                                                                                                                                                                                                                                                              |
| `create_presentation`        | Slide-style presentations (PPTX); one layout per slide; three curated designs: `studio` (light), `midnight` (dark keynote), `editorial` (warm serif)                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `create_document`            | Spec-driven Word (DOCX), or a print PDF of the same spec (`format: "pdf"`), via exclusive typed blocks (`{type, …}`, grammar-safe key order); the TOC ships filled in (bookmarked entries, estimated pages, no "update fields" prompt on open); append/patch refuse a file edited since its spec was written                                                                                                                                                                                                                                                                     |
| `create_spreadsheet`         | Spec-driven Excel (XLSX); sheets, formulas, formats; append / patch with an inventory (cells of existing workbooks: `edit_document`)                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `edit_document`              | Surgical edits of existing Word / Excel / PowerPoint / PDF files (see _Working folder_)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `get_artifact_craft`         | On-demand artifact craft doctrine (dashboards/planners/trackers/Word)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `run_analysis`               | Chat and code. File overview without code; Python over `df` (tables), `data` (JSON) or `file_text` (text/PDF/Office/EPUB/OCR through the document decoders); `inputs=[refs]` or a folder ref (`Rechnungen/`) loads many files into one sandbox — tables as `dfs[name]`, each input's text as `texts[name]`; complete document text and explicit unsupported-format errors; matplotlib plots via `PLOT_DIR` savefig → delivered as `artifacts/charts/*`; deterministic `output_file` transforms (`.xlsx` renders a real workbook from a tabular result, sandbox stays write-free) |

The chat inspector **Overview** lists the session's created and uploaded files; HTML artifacts open in the **Canvas**. Chat mode favors artifacts over raw code dumps. Images come from image MCP servers the user connects.

---

## Chat projects (Chat mode)

**Projects** sidebar: persistent chat projects with:

- Name, summary, custom instructions
- Attached documents and read-only folder paths
- Scoped sessions and shared memory within the project

Tools: `list_project_chats`, `read_project_chat`, `list_project_documents`, `save_project_document`, `update_project_instructions` (asks first and shows the new text; reusing untrusted content makes it a forced ask).

---

## Chat list: pin and archive

Every client (Mac sidebar, Windows/Linux sidebar, iPhone companion) can **Pin** a chat (it leads the list) and **Archive** it (it leaves the list for the collapsible **Archived** section; Unarchive restores it). Archiving is filing, not deletion: it asks for no confirmation (Mac and Windows/Linux offer Undo in place), a chat that is still generating keeps running, and a new message from you in an archived chat brings it back. Delete stays available and still confirms. The runtime owns the order — pinned, then most recent, archived chats most recently archived first (`sessions/session-list-filing.ts`, IPC `setSessionArchived` / `setSessionPinned`) — clients render it as sent.

---

## Working folder (Chat cowork)

Attach a folder to a chat (composer folder button, or **+ → Work in a folder**). Mokun then works _in_ that folder like a colleague with access to it:

- **Read anything by ref.** `workspace_read` reads PDF (including form fields), Word, Excel, PowerPoint, CSV, EPUB, emails (`.eml`, `.emlx`, `.mbox`, Outlook `.msg`, attachments included), Apple Numbers, photos (size, date taken, text) and scanned pages (on-device OCR — Apple Vision on macOS, bundled PP-OCRv5 elsewhere) as structured units with addresses — `Lizenzen.xlsx#Kosten!A1:F9`, `Bericht.pdf#p=4`, `Deck.pptx#slide=7`. Long reads end with the ref to continue.
- **Find inside documents.** `workspace_search` searches the text inside documents and returns hits with refs; `search_project_knowledge` finds topics across the folder (file cards, then passages). The folder is indexed in the background — the composer chip shows progress; files you ask about are prepared first.
- **Compute across files.** `run_analysis` loads every sheet and table (also tables in PDFs, slides and Word files) as DataFrames; several refs in `inputs` land in one run; `row_refs(frame)` maps results back to cells.
- **Answers with sources.** Facts from folder files come with their ref; the chips open the file at the page / cell. Numbers stated in an answer are checked against values the tools actually returned.
- **Deliverables into the folder.** `create_document` / `create_spreadsheet` / `create_presentation` write into the folder by default (never overwriting a file Mokun did not create), with charts (native in PowerPoint, pictures in Word/Excel, `chart.from` a document ref), PDF export (`format: "pdf"`), templates (`template: ref` — Word takes the template's styles, PowerPoint builds the slides on its masters and layouts, Excel builds on the template workbook's theme and cell styles) and a structural check via `artifact action=validate`.
- **Edit existing files.** `edit_document` changes a Word/Excel/PowerPoint file in place with ops (replace text, fill `{{placeholders}}`, tracked changes, comments, adding / rewriting / removing real Word footnotes, cells and formulas, rows, sheets, slide tables and notes) — everything else in the file stays untouched; structural workbook edits that would lose charts/pivots go to `<name> (edited).xlsx`. It also edits PDFs: merge, split, extract, reorder, rotate or delete pages, watermark, page numbers, metadata, fill and flatten forms (reading a PDF lists its form fields), remove a password the user gives, image watermarks, a visual signature stamp, and redact text, page areas or whole pages by burning them out (those pages become images; redacted text also goes from bookmarks and document metadata). PDF editing works on every platform (PDFKit on macOS, pdf-lib elsewhere).
- **See what a file looks like.** Word, Excel and PowerPoint files are paged into a PDF (macOS Quick Look, or LibreOffice — installed, or the optional **Office rendering pack** from Settings → Chats & Attachments, a pinned LibreOffice download of roughly 220–375 MB depending on platform, offered only after showing its size): the agent can look at any page, slide or sheet, `artifact action=validate` reports the rendered page count, and the Mac and Linux/Windows inspectors preview these files inline, page by page.
- **Recordings.** Audio and video files are transcribed when opened (timestamped `t=` refs; Apple speech recognition on macOS, bundled whisper.cpp elsewhere). To make a whole folder's recordings searchable, the working-folder chip shows how many there are, their length and the estimated time; after you confirm, they are transcribed in the background (transcripts stay in Mokun's cache, the folder is not changed).
- **Many files.** The agent can hand groups of files to read-only explore agents that report findings with refs.

Read-only folders (project folders, references) are readable but never written.

---

## Knowledge systems

See **[Knowledge Systems](Knowledge-Systems.md)**.

| System            | Tools                                                                                                                                                |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Memory            | `extract_memory`, `recall_memories` — hybrid FTS + EmbeddingGemma embeddings                                                                         |
| DocSync           | `search_docs` — offline version-pinned framework docs (code projects; DocSync pane + `mokun docs …`)                                                 |
| Project knowledge | Kept current in the background (file watcher + reconcile); search via `search_project_knowledge` (chat) / `workspace_navigate mode=knowledge` (code) |

**Auto memory** (on by default, `autoMemoryEnabled`): background extraction after chat turns.

---

## Agents (Mac and Tauri)

An agent is one recipe file — `.mokun/agents/<name>.md` in a project or `<configDir>/agents/<name>.md` app-wide — that the user starts and that runs as its own chat. It is the same definition file that code mode offers `spawn_subagent` as a named helper; the extra frontmatter below only matters to user-started runs.

| Field           | Meaning                                                                                                                                                                                                                                                           |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`          | The handle: what follows `@` (letters, digits, `-`, `_`)                                                                                                                                                                                                          |
| `title`         | Display name in any script                                                                                                                                                                                                                                        |
| `description`   | One line shown in lists                                                                                                                                                                                                                                           |
| `model`         | Optional `{provider, id}`; absent = the app default                                                                                                                                                                                                               |
| `thinking`      | Optional thinking level id of the run chat (the ids of the chat thinking picker, e.g. `off`, `high`); absent = the app setting. Clamped to what the model offers at send time                                                                                     |
| `tools`         | Optional tool names the agent uses                                                                                                                                                                                                                                |
| `triggers`      | `schedule` (`every: hour\|day\|weekday\|week\|once\|cron`, `at: "HH:MM"` local time, or an ISO local date-time for `once`, `cron:` a 5-field local expression, `hours`, `days`) and `folder` (`path`, `pattern`, `recursive`); a bad entry is dropped with a note |
| `grants`        | Permission rules that hold without you while the agent runs from a schedule or folder                                                                                                                                                                             |
| `notify`        | `{mode: always\|when_result\|never}` (old `done: true\|false` still read); default `when_result` for agents with a schedule or folder trigger                                                                                                                     |
| `paused`        | `true`: no schedule or folder start (stored per user, not in the repo file; honoured from the file only for user agents); `@`, Run now and test runs still work                                                                                                   |
| `session`       | `new` (default, a chat per run) or `same` (every run is appended to one persistent run chat)                                                                                                                                                                      |
| `deliver`       | `[file]`: also write the final answer as Markdown into the project's library (`library/agent-runs/<agent>/<date>.md`)                                                                                                                                             |
| `mode`/`script` | `mode: script` runs the command `script` in the shell sandbox without a model call; needs a matching `Bash(<command>)` grant, empty output is a quiet run                                                                                                         |

The body is the instruction. Imported `.claude/agents` and plugin agents are listed read-only (copy one into Mokun to edit it).

- **Triggers.** `@name` in any chat composer (always on; the rest of the message is extra input and attachments travel with it; the current chat's history stays untouched and shows a persisted "started" notice linking to the run chat), a **schedule** (including a one-time `once` and a `cron` expression in local time), a **new file in a folder** (one run per settled batch of matching files; the folder is readable by that run; a per-trigger seen-set of path, size and mtime means a replace-save is not new and a burst over the batch limit is rescanned), and **external start**: `mokun agent run <name>` and the deep link `mokun://agent/run?name=<handle>&project=<id>&text=<text>`. Link consent is keyed on project + agent + source + trust digest (old consents ask once more), parsing is pinned by `contracts/agent-deep-link.json` for Mac and Tauri, a link to an untrusted agent offers "Review and trust", it can be revoked and is dropped when the agent is deleted; a link that carries text always asks. A link asks once per agent ("Allow links to start @name?") before it starts; such a run keeps your normal approvals and is marked as started from outside. Schedules and folders fire for chat projects, app-wide agents and, in a code runtime, that workspace's own agents (see Keep-alive). Not yet: mail, webhook, tool events, calendar, chaining.
- **Runs are chats.** Every run is a chat with a run origin and its own history (last 50 per agent; older never-opened runs are archived, not deleted). Run chats show in the chat list only while they wait, have failed, were started with `@`, or have been opened.
- **Unattended behaviour.** A run started by a schedule or folder may use exactly the agent's `grants`; anything else raises the normal ask, the run waits under "Waiting for you" and a notification offers this time only / always allow (adds the rule to `grants`) / end. While one run of an agent runs or waits, its further scheduled runs are skipped and recorded and new files wait for the next run — runs never stack. Runs started with `@`, run-now or a test run use your normal approvals. An answer carries the id of the ask it belongs to; a stale id is rejected (`stale_ask`), so a notification can never answer a different ask. A run whose process died or whose chat was deleted settles instead of blocking the agent; skipped occurrences collapse into one record with a `skipCount` and have their own cap, so they do not push real history out.
- **Skills and MCP.** An agent definition may list `skills: [id, …]` (installed skill ids; absent = none): every run activates them through the same activation a typed `/skill` gets in a chat, and the editor offers the catalog the chat's skill picker lists. Loading a connector the user set up (`enable_mcp_server`), finding and calling tools (`search_mcp_tools`, `call_mcp_tool`) need no rule; the tools themselves stay governed by the grants.
- **Trust.** An agent file from a repository or an import (Claude folders, plugins) that holds `grants`, `mode: script` or an unattended trigger does nothing on its own until you trust it: unattended starts are blocked (`needs_trust` on the agent row), grants are not applied and scripts do not run. Trust is a digest of prompt, tools, grants, script, mode, triggers (folder pattern, recursive), model, notify, deliver, session and, when set, skills, stored outside the workspace and keyed by the canonical project root; changing any of them asks again (existing trust became `changed` once). Saving trusts only what Mokun wrote, and `addAgentGrant` never applies an untrusted file's grants. Saving from Mokun's own editor or `trustAgentDefinition` records it; every agent with grants, a script or an unattended trigger needs it whatever its source (app-wide agents that existed before ask once). A folder trigger is allowed only under your home folder, never in a hidden folder, `Library` or `AppData`, and is re-checked when the run starts. The agent's definition folders (project, app-wide, `~/.claude/agents`) are protected write targets; the shell sandbox denies them and, without a sandbox, a command that names one (after quotes, `./`, `..`, `cd` and globs are resolved) is refused, so a run cannot rewrite its own grants.
- **Catch-up and retries.** On runtime start or wake only the most recent missed schedule occurrence is considered, and it runs only while it is nearer than the next regular one; older ones (and a stale latest one) are recorded as skipped (`missed`). A start that cannot happen yet — the agent is busy, the model endpoint or an MCP server is not reachable yet — keeps the occurrence due and is retried (30 s, doubling to 30 min; at once when a run ends); if it expires unrun it is recorded as skipped with the cause, every time. A `once` run waits until it runs. Folder files wait until their size has settled, survive a restart, and files that arrived while Mokun was not running are processed once the folder is known. The agent's status shows what is due (`pending`). Schedules follow the time zone the Mac or desktop client reports (`X-Mokun-Time-Zone`).
- **Pause.** Each agent has a pause switch and the app has a global "Pause all automations" (menu bar / tray; setting `agentsPaused`). While paused, schedule slots are recorded as skipped (paused) and **folder events are dropped, not replayed** on resume. **Resuming never catches up missed slots.** `@`, Run now and test runs ignore the pause.
- **Results inbox.** Every finished unattended run is listed newest first under Automations › Results (the Mac sidebar row for agents) (All / Unread / Problems: failed, blocked, skipped, with the reason). Unread means finished and never opened; opening the run chat reads it. The sidebar badge is waiting plus unread. Each agent has its own run history.
- **Quiet runs.** With `notify.mode: when_result` the launcher asks the model to answer with the single token `[NOTHING_NEW]` when there is nothing to report; such a run is `quiet`: no notification, not unread, listed under All only. Failures and waiting runs always notify.
- **Preflight.** Before every unattended start Mokun checks that the model is reachable, the MCP servers the agent names are connected and the trigger folder is readable. A failure does not start the run: it is recorded as blocked with the reason, notified once per agent until the configuration changes, and shown on the agent row. "Check now" (`checkAgent`) runs the same check on demand.
- **Permissions.** The _Allowed_ card is a structured editor that writes the usual rule syntax (no second permission plane): connections per MCP server (the individual tools you tick, or "all tools of this server"; a server's own claim that a tool only reads or deletes is shown beside it and never grants or withholds anything), files and folders (Read / Read + write / + Delete), web, commands and a fallback (pause and ask / end run). **An allow path rule needs every path of a call to match, in every chat, both as spelled and as resolved (a symlinked `//abs` rule now asks); a call with an undeclared path-like argument matches no allow rule, and a move's source counts as a delete. An `Edit` or `Write` allow rule no longer covers deleting: deletion is its own level, `Delete(<path>)`, never a default** (deny and ask rules still cover the whole family). Runs record which grants they used; grants unused for 30 days are offered for removal; after repeated allowed reads a broader read rule is offered once, never for writes or deletions.
- **Dry run.** "Dry run" (German UI: "Simulation"; the real "Test run" is "Testlauf (echt)") in the editor runs the agent with read tools for real and simulates write- and delete-class tools (unknown tools count as write): only a strict side-effect-free list runs for real; an MCP tool is neither run nor simulated on a server's claim: the first call of each MCP tool pauses and asks "Simulation: run it for real?" (run / skip, held for that tool until this dry run ends, never persisted, never answered by an always-allow list; the ask is a normal ask in the waiting list, without "Always allow"), tools you ran become proposed named-tool grants and skipped ones are listed as "would call"; so memory extraction, process kill and verify / index / smoke scans are simulated too. The calls are listed as "would do" and the rules that would cover them are offered as grants, naming exact files or a single domain (never a directory glob or a bare tool). A dry run never delivers files. The separate "Test run" uses your normal approvals. Draft, suggestion and dry-run rules reject public suffixes from the real list (`tldts`: `WebFetch(domain:com)`, `s3.amazonaws.com`), IP, loopback, private and metadata hosts, and drive roots. Drafts from the describe field carry only scoped rules.
- **Templates and drafts.** A runtime catalog of ready agents (`listAgentTemplates`, localized, same on Mac, Tauri and iPhone) opens the editor pre-filled; the describe field drafts an agent through one model call (`draftAgent`) and shows a confirm card, falling back to a plain pre-fill if the draft fails.
- **Delivery.** Besides the run chat and notification, `deliver: [file]` writes the answer to the library. Mail, Telegram or Slack delivery is an MCP tool the instruction may call under a grant; there is no special code.
- **iPhone.** The companion shows waiting runs (answer once; no remember options, prompt, tools or argument text), the inbox, and agents with Run now and pause. It notifies **only while the app is connected to the Mac** (in front, or in the short window iOS gives a backgrounded app) and announces a run that ended meanwhile when it reconnects; there is no push service.
- **Keep-alive.** While any trusted agent has a schedule or folder trigger, paused or not (`agentsStatus.keepAlive`; Resume stays reachable) the client keeps the runtime alive after the last window closes: the Mac stays in the menu bar, Tauri in the tray (Windows tray; Linux StatusNotifierItem). The runtime decides what to keep (`listScheduledWorkspaces.plan`) and writes the tray / menu content in the client's language (`agentsStatus.tray`); clients only draw it. Tauri also keeps a bounded background chat runtime for app-wide agents while a code project is open. On a Linux desktop without a tray host, closing minimizes instead of hiding and a one-time notification says Mokun keeps running. "Start at login" is a setting, default off.
- **Creating.** A form (When / What / Allowed / After) with a model picker that warns when a local server has one or an unknown number of slots; the describe field drafts the agent (see Templates and drafts); "Make an agent from this chat" pre-fills it from the true first message and the tools that ran (`getChatAgentSeed`); a test or dry run pre-fills the grants from the tools it used.
- **CLI.** `mokun agent list [--project <id>] [--json]` and `mokun agent run <name> [--project <id>] [--text <text>]` talk to the running app (exit 3 when none runs); see Headless below.
- **Permission editing.** The runtime owns the rule grammar: `describeAgentGrants` returns the sentence, per-rule labels, an `unused` verdict and the editor `sections` (connections with `allTools`, per-tool `allowed` and the server's optional `hint`, folders, web, commands, other); `editAgentGrants {grants, change}` (`tool`, `serverWide`, `removeServer`, folder, web, `command`, `commandPattern`, raw rule) is the only writer of rules and returns the new grants without saving. `command` allows exactly the typed command (a `*` in it is a literal star; chains, redirects and nested shells are refused); only `commandPattern` writes a rule whose `*` / `:*` are wildcards. A command row is `{command, rules, unused, pattern?}`, and `pattern: true` (also on the item) marks a rule covering more than the text spells. Mac and Tauri render the sections and carry no grammar of their own.
- **IPC.** `listAgents` (`allProjects`: every served project's automations in one call; each row carries `homeProjectId` / `homeProjectName` — `null` = no project — and `callable`: app-wide `user` definitions are the callable ones, runs live in the home), `moveAgent` (to another home project, or between project-only and callable; refuses with `agent_running`, `agent_exists`, `needs_trust`, `callable_needs_no_project`, `project_*`), `saveAgent` (`projectId: null` = no project; unknown / archived / design homes are refused with `project_not_found` / `project_archived` / `project_design`; `expectedDigest`: the `trustDigest` the editor loaded, a changed file is refused with `errorCode: "agent_changed"`; `create`: a name that exists is refused with `"agent_exists"`), `deleteAgent`, `runAgent` (`dryRun` — with an unsaved `definition` + `scope` for the editor's draft, `attachments`, `fromSessionId`, `external`; `errorCode: "wrong_runtime"` when a code runtime is asked for a chat project's agent), `listAgentRuns`, `listAgentInbox`, `setAgentPaused`, `setAgentsPaused`, `checkAgent`, `addAgentGrant`, `getAgentsStatus`, `listAgentTemplates`, `getChatAgentSeed`, `draftAgent`, `describeAgentGrants` (`sections`), `editAgentGrants`, `previewAgentTrigger`, `listScheduledWorkspaces` (`plan`), `getModelServingSlots` (`warn` / `gated`: unattended runs wait for a single-slot local endpoint), `suggestAgentName`; the `agentsStatus` state field carries waiting runs, `recentEnds` (settled unattended runs with the runtime's `notifies` verdict), unread count, global `paused`, next runs, every agent (with `paused` and preflight `diagnostics`), `keepAlive`, `tray` (localized tray / menu summary), `workspace` (code runtime) and trigger diagnostics ([Architecture](Architecture.md#communication)).

---

## Sub-agents, sessions, todos & run goal

| Tool                 | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `spawn_subagent`     | Always offered. `{prompt, description?, agent_type, background?, ctx_files?}` — `explore` is read-only, `general` has the main agent's tools minus the sub-agent tools (in a git repo it works in its own worktree and is merged back; the worktree stays when a git-ignored folder in it differs from the project's, and the report names the difference); named agents from `.mokun/agents/*.md` (and read-only `.claude/agents/`, plugin agents) are extra `agent_type` values. Up to 50 turns per run; returns a report. A sub-agent runs on the chat's model; when the chat's model list holds two or more, `spawn_subagent` also takes `model` (an id from that list, plus `provider` when that id is listed under several providers), and a named agent file's own `model` is honoured the same way. `background: true` returns at once (report arrives as a notice; the answer waits for it) |
| `subagent_task`      | `{action: "message"\|"wait"\|"stop"\|"list", agent_id?, message?, background?}` — resume a finished sub-agent with its conversation intact or queue a message into a running one; wait for background reports; stop; list the roster                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `workplan`           | Code mode planning frontdoor: durable workplan steps/slices and the project-layout ledger. The todo list is `update_todo_list` in both modes. A slice whose only open check is a test run that cannot run on this computer moves on, marked as not verified. The `[TASK TRACKER]` tail is a compact status mirror — KV-safe.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `request_user_input` | Structured question dialog (options + freeform)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `request_run_goal`   | Reclassify submit as `investigate` vs `change`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `synthesize_skill`   | Chat only: save a SKILL.md from the conversation (available from the next message; review or delete it on the Skills page in the sidebar)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |

Sub-agent writes are booked like the main agent's own and trigger verification. Named agents (`.mokun/agents/*.md`) are the same files the user starts as [Agents](#agents-mac-and-tauri); their `model` picks the sub-agent's model (see above); their `title`, `thinking`, `triggers`, `grants` and `notify` fields are ignored when a code agent spawns one as a helper. A model the spawn names runs on its own provider's endpoint, probe and prompt budget; it is accepted unasked only when it runs on the chat's provider and is hosted or already loaded — another provider (the data would leave for another company) or a local model that is not loaded (it would swap the chat's model out of memory) only when the user named it in the chat, otherwise the call is answered with an error and nothing starts. An id listed under several providers runs on the chat's provider; `provider` (offered only then) picks another listing, which the user must have named together with the model. The report names the model and provider a run served on when it was not the chat's own. Sub-agents never appear on the iOS companion; up to 4 run in parallel on a hosted endpoint, as many as the server reports slots on a local one.

**Talking to other sessions** (code and chat, not the iOS companion): the one `session` tool carries four actions (it replaces the former single tools `list_sessions`, `send_session_message`, `read_session`, `suggest_side_task`, whose names stored histories still resolve). `session action=list` lists this app window's other conversations — chats running in parallel first, then recent saved ones — with id, title, status and latest request. `action=send {to, message, intent}` hands one of them a message: a running chat reads it at its next step (it joins that chat's composer queue as a steered item and passes its `UserPromptSubmit` hook), an idle or saved one starts working on it (opened in the background; the window keeps its chat). It never waits — a reply arrives later as a message of its own. `action=read {sessionId, lastTurns?, skipTurns?}` reads one of them back, read-only: the newest visible turns as text (user and assistant messages, tool steps with failed ones marked, and the notices the user saw, such as a failed model request), secrets redacted, within a window-scaled budget; every cut is stated (`omittedEarlierTurns` / `omittedLaterTurns`) and `skipTurns` pages back. It reaches exactly the chats `action=send` reaches (this project's, never an incognito chat; a saved one is read from the store, not opened), and its result is untrusted by origin like a web page (`TRANSCRIPT_READ_TOOLS`). The receiving chat sees an envelope naming the sender and saying it is not the user, and keeps its own permission rules. The message is foreign input, not the user's: it sets no brief or goal (a run it starts begins as ask / investigate until the model declares a goal), whitelists no command or destination, and its text enters the receiving run's untrusted-content ledger (`isSessionSourced`). A chain of messages between sessions stops after `MAX_SESSION_MESSAGE_HOPS` (6); every message you type resets it. See `packages/runtime/src/agent/session/session-messages.ts`.

**Side tasks and chapters** (code and chat): `session action=suggest {title, summary, prompt}` shows a card for an out-of-scope issue the agent noticed; **Start task** (`startSideTask`) opens it as a new background conversation (its own worktree in a git checkout), **Dismiss** keeps a one-line note. `mark_chapter {title, summary?}` draws a chapter divider; the `conversationOutline` wire scalar (chapters, else one entry per request, from 3 entries) feeds the floating table of contents at the transcript's right edge (`agent/presentation/conversation-outline.ts`).

**Browser pane** (code and chat): `browser` drives one persistent headless Chromium page per conversation (`tools/browser-pane/`: navigate, snapshot (ARIA), click / type by role + name, text or coordinates, press, scroll, read_text, screenshot → vision, back / forward / reload, close; DevTools: `console` and `network` read the active tab's logs and requests and `evaluate` runs page code — all three need Settings › Browser developer mode, and `evaluate` always asks the user). The user watches the same page in a side pane beside the chat (CDP screencast frames at device pixels — JPEG while the page moves, one lossless PNG once it is still — as raw bytes from the long poll `GET /api/browser-pane/frame`; input via `browserPaneInput`, applied in arrival order; paste, copy and cut carry the client's own clipboard — the pane's Chromium has none: a `paste` input becomes a page-visible `paste` event plus `insertText` unless the page cancels it, a `copy` / `cut` answers with the page's selection in `text` for the client to write, `browser-pane-clipboard.ts`) — the user opens it, and it also opens on its own when the agent opens a page while no client shows it (`revealSeq`; a pane the user closed reopens only on the agent's next page open, never for an old one). The page lives in tabs (new tab, switch, close; popups and `target=_blank` open a tab); the agent works on the active tab and manages tabs itself (`browser` actions `tabs`, `new_tab`, `switch_tab`, `close_tab`); like the Canvas, the pane can fill the detail (full screen; Escape leaves it). The pane's target button picks an element for the chat (`browserPanePick`): an outline follows the pointer (an inert in-page overlay that exists only while picking — headless Chromium paints CDP overlay highlights into neither screenshots nor the screencast; Escape cancels), and a click turns the element into a reference chip in the composer (`<tag>` + accessible name). Its Markdown context (page, element, role / accessible name, a unique CSS selector, box, visible text and an HTML excerpt; `browser-pane-pick*.ts`) is admitted through the one attachment registry as a picked reference (`admitReference`, stored in the session's hidden `uploads/.references/`), so it never shows up among the chat's files while the model reads it as an attached document and can act on the same element in the open page. Looking is read-only; clicks, typing and navigation ask like other outward actions — except on the app the conversation is building: a local origin (localhost, `127.0.0.1`, `*.localhost`, `*.test`) that one of the chat's own running shell tasks announced in its output (a dev server's `Local: http://localhost:5173/`, `browser-pane-dev-origins.ts`) needs no dialog, so the agent can start the server and click through the change like a preview. Other local services and every remote page keep asking; a settings `ask` rule still forces the dialog. The ask names the action with its exact target, typed text or URL — resolved the way the handler resolves it (`browser-pane-call.ts`), so a selector that wins over a friendlier name is the one shown — and the open page it acts on, read from the pane, not from the model (`describeBrowserCallForApproval`). The element keys are grouped into objects (`target`, `to` for a drag's drop point, `region`, `viewport`, `options`; the older flat keys `selector`, `role`, `submit`… resolve to the same call), and the actions go beyond click and type: `hover`, `drag`, `set_value` (select options, checkbox / switch state, text), `find` (refs of matches without a snapshot), `viewport` (emulate a phone, tablet or custom size and a color scheme per tab — popups inherit it, `desktop` resets both; the pane shows the emulated size with a reset button, and screenshots are taken from the emulated render), zoomed / scaled `screenshot`s, and `batch` — up to 16 ordinary calls in order on the active tab in one tool call, stopping at the first failure (DevTools, workflows, tab and close actions never run inside one, `navigate` only as the first step, a step that returns data only as the last; one approval lists every step, a host allow rule covers it only when it would cover each step, and text entry keeps asking). The agent's optional `purpose` argument appears below, marked as the agent's own words. "Always on <host>" allows navigation and clicks on that host from then on (a `browser(domain:…)` rule in the user's settings, removable under Settings › Shell › Permission rules); typing and key presses keep asking. Agent navigation is limited to http(s) and loopback (no private/metadata addresses). Recorded page interactions can be saved as named workflows (`record_start` / `record_stop`, one JSON file per workflow under `.mokun/workflows/`, shared across the workspace's sessions); the user's own clicks and typing record too, `run_workflow` replays one after a single approval (its steps then run as the agent, without re-prompting per step) and `list_workflows` lists them. Ads are blocked with uBlock Origin's lists (`browser-pane-ad-block.ts` + `browser-pane-ad-block-lists.ts`, Ghostery filter engine): every list uBO enables by default (its filters, EasyList, EasyPrivacy, malware and server lists) plus all regional lists for every language, taken from uBO's own catalog; annoyance and cookie-notice lists stay off, as in uBO. Network requests are filtered and banner slots hidden; pages on the user's own machine (localhost, `*.localhost`, `*.test`) are never filtered. The compiled engine is cached in Mokun's config dir and refreshed every 4 days (a list that could not be downloaded is retried within the hour); without lists the pane browses unfiltered.

**The user's own browser** (code and chat): with the [Mokun extension](https://chromewebstore.google.com/detail/mokun/khnpkbmlkeehkgmfbpclkmdommbjkpnn) in Chrome, Edge or Brave, `browser` takes `engine: "chrome"` and works in the user's own tabs, with their sign-ins (`tools/browser-pane/chrome-extension/`, a loopback relay; the extension is `apps/browser-extension`). The key is offered only to chats started while the extension is installed, and it is meant for requests that name the user's own browser; everything else stays in the pane. `tabs` and any look at a page (`snapshot`, `read_text`, `find`, `screenshot`) connect by themselves; an action on a page never does, so the permission rules always judge the page it lands on. The first connection opens the extension's connect page, where the user picks the tabs; later ones skip the question once they ticked "Let Mokun connect without asking from now on", and then a tab is shared by dragging it into Mokun's orange group (`Mokun`, `Mokun Code`, numbered when several chats are connected). Answers carry the connection (`connection`: browser, state, what to do next) on `tabs`, on the first answer of a connection and whenever there is none (`browser-pane-connection-answer.ts`). With the extension in several browsers the paired one is taken first; `tabs` with a browser name as `value` switches, and the answer names the others. `navigate` opens beside a tab the user shared, never over it. After the user presses Disconnect, the running task does not reconnect and the next connection asks again, pairing or not. Disconnecting leaves every tab open. Permission rules are kept per engine, so "Always on <host>" for the pane does not cover the user's browser. Not available there: viewport and zoom emulation, saving downloads into the chat's folder, and writing cookies or site permissions.

**Run goal** is harness control, not a free-form mode switch: bootstrap detection picks a default; when a review/audit request was misclassified as “edit the repo” (or the reverse), the model calls `request_run_goal` instead of fighting unreachable write exits. See `packages/runtime/src/agent/policy/run-goal-policy.ts`.

---

## Skills & rules

| Mechanism               | Location                                                                                                                                                                                                                                                                                                                           |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **AGENTS.md**           | Repo root + `AGENTS.override.md` and Claude/Gemini/Cursor/Copilot/Windsurf/Cline aliases; global `~/.mokun/AGENTS.md`; nested files on first touch                                                                                                                                                                                 |
| **SKILL.md**            | Project `.mokun/skills/`, `skills/`, `.agents/skills/`, `.claude/skills/`, `.cursor/skills/`; home `~/.config/mokun/skills/`, `~/.agents/`, `~/.claude/skills/`, `~/.cursor/skills/`; Claude Code plugins; install from a GitHub URL or a `.skill` / `.zip` file                                                                   |
| **Built-in help**       | `mokun-help`: Mokun's own manual (this catalog and the GUI Guide) as a read-only skill, loaded for questions about the app itself; it links Settings pages as `mokun://settings/<page>`, and `mokun_app_status` reads how the user's app is set up (model, approvals, sandbox, memory, connectors; never keys, addresses or paths) |
| **Project conventions** | Optional leftover `.mokun/conventions.md` (not auto-created; AGENTS.md is the owner)                                                                                                                                                                                                                                               |

See [Guardrails](Guardrails.md), [Skill System](Skill-System.md).

---

## Project hooks

`.mokun/hooks.json` — lifecycle hooks (shell commands) that can block a tool, rewrite its input, or add context:

- Events: `SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `PostToolUseFailure`, `PostToolBatch`, `Stop`, `SubagentStop`, `PreCompact`, `Notification`, `SessionEnd`
- Project hooks run only after you approve them; the approval pins the config and the scripts it runs
- Managed and user-level hook files; Claude Code hooks are imported read-only behind a separate approval
- Editable in the app or via IPC

Implementation: `packages/runtime/src/agent/hooks/project-hooks.ts`

---

## Checkpoints & rewind

Per-message file snapshots in the project's folder under Mokun's data directory, `projects/<project id>/checkpoints/` (newest 20 runs per conversation); never inside your project.

- Hover user message → **Restore checkpoint** (files + conversation; later checkpoints are undone too); **Undo** takes the restore back until the next message
- Per-turn **Files Changed** card → **Undo** one file without rewinding the conversation
- `workspace_revert` lets the agent roll back its own writes from the current submit
- Shell writes are captured through ghost snapshots, so restore covers them too

See [Guardrails](Guardrails.md#checkpoints--restore).

---

## macOS app UI

| Feature                  | Notes                                                                                                                                                                                                                                                                                                                                            |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Appearance**           | System / Light / Dark                                                                                                                                                                                                                                                                                                                            |
| **Smooth streaming**     | 60fps typewriter (`chatStreamRevealMode`: smooth \| instant)                                                                                                                                                                                                                                                                                     |
| **Turn presentation**    | Structured thinking/tool steps from runtime (`LiveTurnTracker`)                                                                                                                                                                                                                                                                                  |
| **Control audience**     | Harness steering stays off the chat answer channel (`<system-reminder>` + canary; remanifest backstop). See [Agent Loop](Agent-Loop.md#control-audience-plane-opencode-style).                                                                                                                                                                   |
| **Context meter**        | Composer ring showing context use; opens the session overview (tokens, cost per submit and session)                                                                                                                                                                                                                                              |
| **Right inspector**      | Code: Files / Uncommitted files (git) / Run log. Chat: Overview (Run log when a working folder is attached or the chat ran shell commands). `Cmd+Option+I`                                                                                                                                                                                       |
| **Workspace editor**     | Code mode: file explorer (create / rename / move / duplicate / delete, checkpointed), code editor tabs, Go to File quick open                                                                                                                                                                                                                    |
| **Chat Canvas**          | Dedicated column beside the transcript for live HTML (sidebar · chat · canvas · inspector). Opens from a chat file card or a new HTML file; full screen fills the middle; Esc exits.                                                                                                                                                             |
| **Chat MCP pins**        | Per session (`patchSessionPins`), not global Settings: the composer MCP picker pins servers for this chat.                                                                                                                                                                                                                                       |
| **Find / export / fork** | `Cmd+F` in-thread; `Cmd+Shift+F` chats; export the open transcript as Markdown, HTML or PDF; edit or fork from an earlier user turn.                                                                                                                                                                                                             |
| **Notifications**        | Settings → Chats `notificationLevel`: Off / Important (a chat needs you; a run failed or stopped before finishing) / All (+ response ready). Every live chat via `sessionActivity` (`outcome`); quiet only for the chat on screen while frontmost. Click focuses the chat — no auto-approve. Routing table `contracts/notification-levels.json`. |
| **Privacy**              | Settings → Privacy explains what stays local and links to the per-project Memory settings on a project's home.                                                                                                                                                                                                                                   |
| **Import data**          | Settings → Import data brings memories, chats and projects over from ChatGPT and Claude exports, LibreChat, Open WebUI, an LM Studio folder or a pasted list. A preview shows what comes along and what stays behind; every import is listed and can be undone. On the Code tab the page leads to the Chat tab (`packages/runtime/src/import/`). |
| **Local backup**         | Settings → Backup zip of Application Support/mokun (optionally password-encrypted; unencrypted, key-like text is redacted); import on another Mac to move data. iCloud Drive is a file copy. Share-setup bundles (`.mokun-setup`) carry skills, command files, named agents, MCP entries (no secrets) and optionally hooks.                      |
| **Voice**                | Dictation in composer; read-aloud on assistant messages (Settings → Voice)                                                                                                                                                                                                                                                                       |
| **Desk pet**             | Optional animated companion beside the chat (`companionPetEnabled`, off by default)                                                                                                                                                                                                                                                              |
| **Permission prompt**    | Inline Allow once / Always allow / Deny; shell-safety warnings; no auto-timeout                                                                                                                                                                                                                                                                  |
| **User input dialog**    | When agent calls `request_user_input`                                                                                                                                                                                                                                                                                                            |
| **Companion app**        | iPhone client for a Mac running Mokun: QR pairing with its own token. The companion server binds `127.0.0.1` unless `MOKUN_COMPANION_BIND` is set — see [Companion app setup](ios-companion-setup.md)                                                                                                                                            |
| **Providers panel**      | 28 provider types incl. Mokun's own engine, LM Studio, Ollama, Azure OpenAI, a ChatGPT plan sign-in and custom endpoints                                                                                                                                                                                                                         |

---

## MCP

MCP servers from `<configDir>/mcp.json` (global) and `.mokun/mcp.json` (project, behind a trust prompt) over stdio or streamable HTTP, with OAuth, elicitation, MCP Apps (`ui://` views) and server prompts as slash commands. Small or pinned servers load with `enable_mcp_server`; the rest are reached through `search_mcp_tools` / `call_mcp_tool`. A connector catalog offers ready-made servers. See [MCP Integration](MCP-Integration.md).

---

## Terminal client

`mokun` in a terminal opens Code mode for the current folder: streaming answers, steps with their output, permission questions with the lines an edit will change, plans, questions, sub-agents, checkpoints, skills, MCP servers, models, permissions and settings. It attaches to the runtime the app already runs for that folder, or starts a shared one that ends by itself once no client and no work is left. Each terminal has its own focused chat. In a pane of herdr, the multiplexer for coding agents, it reports whether that chat works, waits for an answer or is ready, and the command that opens it again (`apps/tui/src/herdr.ts`). Setup, options and keys: [GUI Guide — In the terminal](GUI-Guide.md#in-the-terminal).

---

## Headless / benchmark

```bash
mokun exec --output-format stream-json --permission-mode accept-edits "update the changelog"
mokun agent list --json
mokun agent run morning-briefing --text "focus on invoices"
```

`mokun exec` boots the same runtime as the app and exits `0` / `1` / `2` (completed / blocked or cancelled / failed). A chat that `mokun exec` started says "script" in the terminal client's chat list, and `mokun -c` passes it over until you have opened it (unless there is no other chat). `-m` / `--model` picks the model of that chat only. Text piped in goes along with the task, or is the task (`git diff | mokun -p "review this"`). A refused action leaves the exit code of a completed run at `0`: text output names it on stderr with the option that allows it. The JSON result carries `provider`, `model`, `usage` (what the provider reported) and `permission_denials`; boot and server log lines appear only with `--verbose` or when the run fails. `mokun agent run <name>` and `mokun agent list` start or list the agents of the **running app** through its authenticated IPC (exit `0` ok, `1` failed, `2` usage, `3` no running app); the run keeps your normal approvals and is marked as started from outside.

`mokun mcp` serves Mokun to other agents (Claude Code, Cursor, Codex) as an MCP server on stdio: list / read chats, send to a chat in the running app without moving its window, one-shot headless runs, memory search — [Mokun-MCP-Server.md](Mokun-MCP-Server.md).

---

## Local models (Mokun's own engine)

The provider **Mokun** runs GGUF models on this computer with the bundled llama.cpp (Metal on the Mac, Vulkan on Windows and Linux). Nothing else has to be installed. How to use it: [GUI Guide](GUI-Guide.md#local-models).

| Feature                           | Notes                                                                                                                                                                                                                                                      |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Suggested model**               | Computed, not a fixed list: public test results, the memory this computer can give a model and its reading speed decide which model and which version is offered, with the reasons one click away                                                          |
| **Find models**                   | Search Hugging Face or paste a link; every version with its size, the memory it takes and how long a conversation can get. Too large is a warning, not a lock                                                                                              |
| **Models that need an agreement** | Sign in to Hugging Face in the browser and agree on the model's page; the sign-in is kept encrypted on this computer and goes only to Hugging Face. All other models need no account                                                                       |
| **Downloads**                     | Continue after an interruption, are checked against the published SHA-256 and run on without the window.                                                                                                                                                   |
| **Folders**                       | A standard folder, any number of your own, and on request the models LM Studio and the Hugging Face tools already downloaded. A GGUF file put into one of them appears by itself                                                                           |
| **Memory**                        | Measured by the engine's own estimator for each file. The conversation length is set to what fits, up to 131,072 tokens. Beside a graphics card with memory of its own, a mixture's experts may lie in the computer's memory                               |
| **Word tables on SSD**            | The large lookup table some models carry is read from the drive row by row, so it takes no memory                                                                                                                                                          |
| **Loading**                       | With the first message; one model at a time, shared by all windows and the iPhone app. After 30 minutes without use it leaves the memory                                                                                                                   |
| **Quick start**                   | What the model has read stays on the SSD: Mokun's instructions for every new chat, and the last open conversation. After a restart nothing is read twice. At most a fifth of the free disk, up to 20 GB; never for incognito chats                         |
| **Customize**                     | Per model: conversation length, word table, unload time, temperature, layers on the graphics chip, 8-bit conversation memory, images, further start options from an allowlist. Everything can be put back to automatic; another `llama-server` can be used |
| **Faster engines**                | Where Splash, Basalt or NInfer would suit the installed model and the hardware, a dismissible note with a link says so. Mokun then finds their server; it does not install them                                                                            |

---

## Settings reference (high-signal)

| Setting                     | Default       | Notes                                                                              |
| --------------------------- | ------------- | ---------------------------------------------------------------------------------- |
| `provider`                  | none          | Chosen in Settings › Providers; until then no server is contacted                  |
| `maxContextTokens`          | `65536`       | Manual cap (32k–262k in the GUI); used until discovery finds the window            |
| `autoDetectContextLength`   | `true`        | Read the context window from the provider                                          |
| `requestTimeoutMs`          | 1200000 (20m) | Provider request timeout                                                           |
| `maxContextMessages`        | `30`          | History messages kept in LLM context                                               |
| `maxImageSizeMb`            | `20`          | Per-image attachment cap                                                           |
| `searchBackend`             | `duckduckgo`  | `brave` or `searxng`                                                               |
| `npmIgnoreScripts`          | `false`       | Require `--ignore-scripts` on npm install/ci                                       |
| `chatThinkingMode`          | `auto`        | Session thinking level (`auto` = the model's default variant)                      |
| `chatThinkingModeByModel`   | —             | Last level picked per provider + model; that model gets it back                    |
| `designThinkingModeByModel` | —             | The same for designs, which run at `low` until a level is picked for them          |
| `chatStreamRevealMode`      | `smooth`      | `smooth` typewriter vs `instant` snap                                              |
| `notificationLevel`         | `all`         | OS notifications: `off` / `important` / `all`                                      |
| `mapLookupOnline`           | `true`        | Look up places in answers online (map on the place card)                           |
| `autoMemoryEnabled`         | `true`        | Background memory extraction                                                       |
| `chatSpaceMemoryEnabled`    | `false`       | Memory in general chats; offered once when the model first saves                   |
| `projectKnowledgeEnabled`   | `true`        | Document indexing                                                                  |
| `shellOsSandboxMode`        | `prefer`      | `off` / `prefer` / `require` OS sandbox for shell commands, app-wide or by project |
| `shellAutoApprove`          | `false`       | Skip shell prompts, app-wide or by project (flagged commands always ask)           |
| `writeReviewMode`           | `off`         | Ask before writes: `off` / `risky` / `all`                                         |

Full GUI reference: [GUI-Guide.md](GUI-Guide.md#settings-and-projects).

---

## Related docs

| Doc                                                   | Covers                                            |
| ----------------------------------------------------- | ------------------------------------------------- |
| [Verification Harness](Verification-Harness.md)       | Auto-verify, scan tools, done gates, supply chain |
| [Agent Loop](Agent-Loop.md)                           | Orchestrator, loop guards, sub-agents             |
| [Local-LLM Optimizations](Local-LLM-Optimizations.md) | KV-cache, small models, context budget            |
| [Knowledge Systems](Knowledge-Systems.md)             | Memory, DocSync, project knowledge                |
| [Guardrails](Guardrails.md)                           | Rules, checkpoints, permissions                   |
| [GUI Guide](GUI-Guide.md)                             | macOS app reference                               |
| [MCP Integration](MCP-Integration.md)                 | MCP servers, bundled servers, connector catalog   |
| [Development](Development.md)                         | Build, test, release                              |
