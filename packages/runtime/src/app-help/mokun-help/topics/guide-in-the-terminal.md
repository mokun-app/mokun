# In the terminal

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
