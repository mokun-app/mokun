# Sessions

Sessions are full conversation histories, stored in `sessions.db` (SQLite) under `~/Library/Application Support/mokun/sessions/` and listed per project or chat project. The `*.json` files beside the database are the import source and the export format (`mokun session export`) — never a second live copy.

| Action                       | How                                                                                                                                                                                                                                                     |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| New chat                     | **New chat** at the top of the sidebar (⌘N); the button beside it starts an incognito chat (⇧⌘N) — in Chat always a chat without a project; a project's own row, its menu or its home start one inside it                                               |
| New chat in a worktree       | Branch button beside it (Code mode, git repos) — the chat works on a new branch in its own git worktree; the file tree, search, editor, links to files, **Uncommitted files**, **Changes**, **Commit** and new terminals beside it all use the worktree |
| Switch                       | Click any session; a running chat keeps running in the background                                                                                                                                                                                       |
| Rename, pin, archive, delete | Right-click the session (delete asks for confirmation)                                                                                                                                                                                                  |
| Search                       | **Search** row (⌘K) — chats, projects and files (delivered ones, and the open code project's own); **Find in chats or files** (⌘⇧F; in Code mode the project's files) — titles, message text and semantic hits                                          |

Pinned chats sort first; archived chats leave the list and live behind the **Archive** row at its end. The last active session is reopened on relaunch.

Deleting a chat removes its transcript, its traces and the files generated under `chats/<session-id>` (Chat mode). Stop an active turn before deleting. A failed cleanup keeps the transcript so a retry can finish the remaining work. Project-level uploads and memories are shared and stay.
