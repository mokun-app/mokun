# Code agent

Code mode runs **one autonomous agent (Mokun)** — there is no mode picker. It reads files, thinks, edits, and verifies in one loop; best for local models. Review and audit asks are recognized per message (run goal `investigate` vs `change`), and the agent corrects a misread with `request_run_goal`.

**Sub-agents** need no setting. The agent delegates a self-contained task with `spawn_subagent` when you ask it to, when a skill says so, or for a large read-only investigation:

| Type          | Description                                                                                                                                                                                |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **`explore`** | Read-only: locate code, trace behavior, review, plan.                                                                                                                                      |
| **`general`** | The main agent's code tools (minus the sub-agent tools — no recursion): investigate, edit, run commands, verify. In a git repo it works in its own worktree and is merged back afterwards. |
| named         | Agents defined in `.mokun/agents/*.md` (also read from `.claude/agents` and plugins).                                                                                                      |

Named agents are the same files you can start yourself from the Agents page. A sub-agent explores the repo itself (up to 50 turns per run) and returns a report — the main agent sees only that report. `background: true` returns at once and the report arrives later; the main agent cannot finish its answer while a background report is outstanding. `subagent_task` messages a sub-agent (a finished one resumes with its conversation intact; a running one reads the message at its next turn), waits for background reports, stops a run, or lists the roster. Sub-agent writes are booked and verified like the main agent's own. The iOS Companion never gets sub-agents.
