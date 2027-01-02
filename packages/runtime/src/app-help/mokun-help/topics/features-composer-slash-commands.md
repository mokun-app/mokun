# Composer slash commands

Type `/` in the composer. Built-in commands (from `packages/runtime/src/agent/commands.ts`) inject an intent block into the message — they steer the agent, they do not route to a different agent. Only `/compact` (and the unlisted `/clear`) run a harness action directly, and four open a page of the project in the Mac, Windows and Linux app instead of sending anything.

| Command        | Category | Purpose                                                                                              |
| -------------- | -------- | ---------------------------------------------------------------------------------------------------- |
| `/compact`     | Session  | Summarize older context into a bridge now                                                            |
| `/goal`        | Session  | Do not stop to ask until the task is finished                                                        |
| `/clear`       | Session  | Starts a new chat; the one you leave stays in the list                                               |
| `/resume`      | Session  | Opens the search over your chats                                                                     |
| `/model`       | Session  | Opens the model and thinking picker                                                                  |
| `/context`     | Session  | Shows what fills the context window                                                                  |
| `/memory`      | Session  | Opens Memory                                                                                         |
| `/agents`      | Session  | Opens Agents                                                                                         |
| `/hooks`       | Session  | Opens Hooks (code)                                                                                   |
| `/mcp`         | Session  | Opens Connectors                                                                                     |
| `/skills`      | Session  | Opens Skills                                                                                         |
| `/permissions` | Session  | Opens Shell & security (code)                                                                        |
| `/dashboard`   | Create   | KPI / analytics HTML artifact                                                                        |
| `/planner`     | Create   | Itinerary, schedule, route planner artifact                                                          |
| `/tracker`     | Create   | Habits, fitness, progress tracker artifact                                                           |
| `/whiteboard`  | Create   | Frames, notes, shapes and diagrams you can drag and edit                                             |
| `/widget`      | Create   | Compact inline table/cards/checklist in chat                                                         |
| `/table`       | Analyze  | Structured comparison table (inline widget)                                                          |
| `/artifact`    | Create   | General HTML app                                                                                     |
| `/prototype`   | Create   | Interactive prototype / design demo (`artifact`)                                                     |
| `/report`      | Create   | Designed report page (researched or from your text)                                                  |
| `/research`    | Analyze  | Web research + synthesis (a report ends as a page)                                                   |
| `/compare`     | Analyze  | Criteria / tradeoffs                                                                                 |
| `/summarize`   | Analyze  | Condense context                                                                                     |
| `/explain`     | Analyze  | Explain code or concepts                                                                             |
| `/plan`        | Analyze  | Execution plan                                                                                       |
| `/handoff`     | Analyze  | Continuation summary                                                                                 |
| `/review`      | Code     | Findings ranked P0 to P3 with confidence, and a verdict; large diffs go to parallel sub-agents       |
| `/debug`       | Code     | Evidence-first debugging                                                                             |
| `/fix`         | Code     | Narrow bug fix + verify                                                                              |
| `/test`        | Code     | Run or add tests                                                                                     |
| `/verify`      | Code     | End-to-end verification                                                                              |
| `/refactor`    | Code     | Structure without behavior change                                                                    |
| `/security`    | Code     | Security inspection                                                                                  |
| `/commit`      | Code     | Splits the changes into self-contained commits and makes them; asks once if your repo runs its hooks |
| `/init`        | Code     | Write or update the project's AGENTS.md                                                              |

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
- **In Git:** commands, skills, agents and hooks in a project's `.mokun` folder show up as new files, so a team can commit them. Everything else there is Mokun's own data and stays hidden from Git
- **Arguments:** `$ARGUMENTS` is everything typed after the command, `$1` to `$9` are its single words. A file without any of these gets the typed text added at the end.
- **Frontmatter** is optional: `description` is the line in the palette (else the first line of the text), `argument-hint` shows what to type.
- **Names** use letters, digits, `.`, `_` and `-`. Built-in commands and skills keep their names: a file called `review.md` does not replace `/review`.
- **Plugin commands** answer to their name and to `/<plugin>:<name>`; when another command has the bare name, only the long form reaches the plugin's.
- **Claude Code's `` !`command` `` lines** run, but not before the message is sent: the agent runs them first with its shell tool, under your normal approval. `@file` stays a path the agent reads. `allowed-tools` and `model` in the frontmatter have no effect: a command file cannot grant itself anything.

Mokun also **infers** the artifact type from prose (dashboard vs planner vs tracker vs widget) when you don't use an explicit slash command.
