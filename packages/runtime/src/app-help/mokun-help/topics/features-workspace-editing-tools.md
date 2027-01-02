# Workspace & editing tools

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

**Git strip** (code mode, clients): one bar above the composer with repo, branch, uncommitted `+/−` lines, the branch's PR and its CI state or its conflict with the base branch, and a split button (Create PR · Create draft PR · Commit · Commit and push · Fix CI · View PR). A rebase, merge, cherry-pick or revert that git has not finished is named there with the number of files in conflict (`tools/git/git-unfinished.ts`); in the middle of a rebase the buttons that commit, push or merge are locked. The runtime owns the data (`gitStrip` wire scalar, `ipc/workspace-git-strip.ts`: git on workspace changes / focus / run activity, `gh` polled every 20 s while checks run, 2 min otherwise) and the wording of each button (`runGitStripAction` → `ipc/git-strip-actions.ts`, submitted like a typed message).

**Pull request care** (code mode): **Look after it** on the strip has the chat look after its open pull request until it is merged or closed, one chat per pull request (`setPullRequestCare`, `agent/pull-request-care/`). The code runtime reads GitHub through `gh` at the strip's pace, with no server and no webhook, so it works only while Mokun runs; a project with such a chat keeps its runtime. Failed checks and new review comments become a request in that chat, shown as an event line (`StoreMessage.pullRequestNews`); a busy chat is told once it is idle. Only comments of people who may write to the repository count, and their text is outside content. A push asks, with a lasting answer for that branch (`permission-push-ask.ts`). A check that fails again after its fix waits for the user; that and "ready to merge" notify. It never merges and never rewrites history.

### Shell (background tasks)

| Tool          | Purpose                                                                          |
| ------------- | -------------------------------------------------------------------------------- |
| `shell_exec`  | Run command (quick wait or background)                                           |
| `shell_start` | Start persistent background task                                                 |
| `shell_task`  | Manage a background task: `action` = `read` / `wait` / `stdin` / `kill` / `list` |

`read_terminal` (code mode) reads what the user ran and saw in the terminal drawer — read-only, most recently active terminals first, the rendered screen text (colors, redraws and erased lines applied; what a full-screen program such as vim or less drew is left out, and the result says when one is still open; `handlers/shell/user-terminal-read.ts`, `terminal-text.ts`). `shell_task` never lists, reads, types into or kills those shells, and no tool writes to the terminal.

Shell commands run in an OS sandbox when available (macOS Seatbelt, Linux bubblewrap, Windows sandbox runtime), offline by default; package downloads are asked about once per project and then go through a proxy to the registries; on macOS sandboxed commands may run local servers (Settings › Shell & security › Local servers, on by default) so the agent can start a dev server and test it in the browser pane. The **terminal drawer** (Code mode; Mac and Linux/Windows) is a real terminal: each tab is the user's own login shell on a PTY (`$SHELL -l`, UTF-8, `TERM=xterm-256color`), started in the workspace and **outside** the agent sandbox, so `cd`, environment, `git push`, `npm install`, Ctrl-C, tab completion, vim and htop behave as in any terminal; it has no timeout and ends when the user exits it, closes the tab or the runtime quits. The Mac app draws it with SwiftTerm, the Tauri client with xterm.js; the drawer keeps its shells when it is closed and reopened. The inspector **Run log** shows the model's background tasks live. A task the model holds in the background (`shell_start`, or a `shell_exec` that outlived its wait) keeps running across turns, Stop and chat switches, like a dev server in a terminal; it ends when the model or user kills it, the conversation is deleted, its worktree is discarded or the runtime quits. Stop kills only the commands the run is still waiting on. Shell writes are captured in checkpoints like tool writes, so Undo and checkpoint restore cover them.
