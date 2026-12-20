# Knowledge systems

See **Knowledge Systems**.

| System            | Tools                                                                                                                                                |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Memory            | `extract_memory`, `recall_memories` — hybrid FTS + EmbeddingGemma embeddings                                                                         |
| DocSync           | `search_docs` — offline version-pinned framework docs (code projects; DocSync pane + `mokun docs …`)                                                 |
| Project knowledge | Kept current in the background (file watcher + reconcile); search via `search_project_knowledge` (chat) / `workspace_navigate mode=knowledge` (code) |

**Auto memory** (on by default, `autoMemoryEnabled`): background extraction after chat turns.
