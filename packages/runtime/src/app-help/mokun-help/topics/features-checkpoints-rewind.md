# Checkpoints & rewind

Per-message file snapshots in the project's folder under Mokun's data directory, `projects/<project id>/checkpoints/` (newest 20 runs per conversation); never inside your project.

- Hover user message → **Restore checkpoint** (files + conversation; later checkpoints are undone too); **Undo** takes the restore back until the next message
- Per-turn **Files Changed** card → **Undo** one file without rewinding the conversation
- `workspace_revert` lets the agent roll back its own writes from the current submit
- Shell writes are captured through ghost snapshots, so restore covers them too

See Guardrails.
