# Chat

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

Commands add intent to your message; they do not switch modes. The palette also lists skills, your own command files (`.mokun/commands`) and MCP prompts (`/mcp__<server>__<prompt>`). Mokun also recognizes plain-language artifact requests ("build a dashboard…") and steers them to the matching artifact family.

Full list: Features.md — Composer slash commands.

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

See Guardrails for details.
