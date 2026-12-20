# Memory

Settings → **Memory & search** (general chats) and a project's home → Knowledge (that project). Mokun extracts and stores facts, decisions and conventions from your conversations in a local SQLite database (`~/Library/Application Support/mokun/memories.db`), scoped per project. Projects always have memory; general chats only after you turn on **Use memory in general chats** — Mokun offers this once, the first time it wants to remember something there. Those memories stay apart from your projects, and incognito chats never add to them.

The Memory pane shows:

- The project's memory switches (see Project panes)
- All stored memory records with category, topic, content, confidence, tags and timestamp
- Search, per-record **Edit…** / **Delete…**, and **Clear All**

Before each message, the most relevant memories are retrieved (keyword + on-device semantic search) and added to the conversation. You can also ask the agent to "remember this" to store a fact explicitly.
