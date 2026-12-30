# Code mode vs Chat mode

Mokun has three surfaces: **Code**, **Chat** and **Design**. The **Code / Chat / Design** switch sits at the top of the conversation column (the welcome screen offers Code and Chat on first launch; Help → **Show welcome again…** brings it back), and **⌘1 / ⌘2 / ⌘3** jump between them. Design is a tab of the same app that works on the same runtime as Chat (see Design). The table compares Code and Chat:

|                      | **Code mode**                                                                                            | **Chat mode**                                                                        |
| -------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| **Workspace**        | Required — open a repo folder                                                                            | Optional — chats live in chat projects; a working folder can be attached per chat    |
| **Best for**         | Fixes, refactors, shipping code                                                                          | Thinking, writing, research, artifacts, Office files                                 |
| **Terminal**         | Bottom terminal drawer (tabbed PTY) + inspector **Run log**                                              | No PTY. **Run log** tab when a working folder is set or the chat ran `shell_*` tools |
| **Inspector**        | Files / Changes (git repos) / Run log                                                                    | Overview / Run log. HTML Canvas is a column beside chat, not a tab                   |
| **Editor**           | Code editor beside the chat, **Go to File** (⌘P)                                                         | —                                                                                    |
| **Checkpoints**      | **Restore checkpoint** on user messages; per-file **Undo** / **Redo** in the turn's Files Changed review | Hidden                                                                               |
| **Regenerate**       | —                                                                                                        | Last assistant turn; earlier turns **Fork from here**                                |
| **Chat projects**    | —                                                                                                        | **Projects** tree in the sidebar; a project's home opens from its row                |
| **Project settings** | General, Connectors, Skills, Memory & search, Shell & security                                           | General, Connectors, Skills, Memory & search, Shell & security                       |

All three surfaces share: the session sidebar, providers, model and thinking pickers, approval modes, memory, skills, MCP, settings and voice I/O.

Full capability matrix: Features.md — Surfaces.
