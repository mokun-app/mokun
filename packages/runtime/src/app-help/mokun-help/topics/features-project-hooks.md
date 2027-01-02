# Project hooks

`.mokun/hooks.json` — lifecycle hooks (shell commands) that can block a tool, rewrite its input, or add context:

- Events: `SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `PostToolUseFailure`, `PostToolBatch`, `Stop`, `SubagentStop`, `PreCompact`, `Notification`, `SessionEnd`
- Project hooks run only after you approve them; the approval pins the config and the scripts it runs
- A hook file of your own for every project; Claude Code hooks (settings files, plugins) are imported read-only; each source (your Claude settings, the project's, every plugin) has its own approval, so a change in one leaves the others running
- An imported hook gets Claude's tool names and fields (`Bash`, `Edit`, `tool_input.file_path`, …) and its `updatedInput` is turned back into the Mokun call; an edit of several files runs it once per file. What Mokun has no equivalent for (other events and hook types, `if`, some matchers) is listed in the settings
- `SessionStart` runs with the first message of a chat (`startup`, `resume`, `clear`) and after a compaction (`compact`); its context reaches the model
- `permissionDecision: "ask"` puts the call to the user in every approval mode
- Opening a project asks about the hooks it brings, together with its connectors; only the ticked ones run. Hooks still waiting are announced once in the chat
- A hook around a tool that fails, hangs past its timeout or is missing is named in the chat once; the tool still runs unless the hook is fail-closed
- The project's settings list every hook under the file, plugin or skill that declares it (**Hooks**; `/hooks` in the terminal client): allow what is new, switch one hook or all of them off. The switches are kept in Mokun, the files stay as they are; your organization's hooks keep running. A command that changes starts switched on and waits for your approval again
- Editable as JSON in the app or via IPC

Implementation: `packages/runtime/src/agent/hooks/project-hooks.ts`, `hook-sources.ts` (list, approval), `agent/project-extras.ts` (what an opened project brings), `hook-switches.ts`
