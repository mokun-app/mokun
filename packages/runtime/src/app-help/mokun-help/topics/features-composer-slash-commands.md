# Composer slash commands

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

`Code` commands appear only in code mode. The same palette also lists installed skills, markdown command files (`.mokun/commands/`, read-only `.claude/commands/`, plugin commands) and MCP prompts as `/mcp__<server>__<prompt>`.

Mokun also **infers** the artifact type from prose (dashboard vs planner vs tracker vs widget) when you don't use an explicit slash command.
