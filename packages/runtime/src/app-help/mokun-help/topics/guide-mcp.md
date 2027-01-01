# MCP

The **Connectors** row in the sidebar (general chats and every project) and a project's home → Settings → **Connectors** (that project only). A connector is an app or service Mokun reaches through a Model Context Protocol (MCP) server. The page starts with the catalog of ready-made connectors — vendor-hosted remote MCP servers such as GitLab, Linear, Notion, Supabase or Canva — and lists your custom connectors below, with their connection status and their tools (individual tools can be switched off). **Add custom connector** accepts pasted MCP JSON. Mokun uses an enabled connector on its own when a task needs it; nothing has to be switched on per chat. Connect writes the same `mcp.json` as Add Server, labels the tile **Connected** when that recipe URL is installed, and opens the provider login in the browser when the server supports it. There is no plugin store.

Servers live in `~/Library/Application Support/mokun/mcp.json` (all projects) and `.mokun/mcp.json` in a workspace (this project). When you open a project that brings its own servers or hooks, one dialog lists everything that wants to start: tick what you know and choose **Allow ticked**, **Block unticked** or **Later**. **Later** leaves it all off and asks again the next time you open the project. The dialog also counts what the project brings that starts nothing: sub-agents, commands, skills and deny rules. A name Mokun has built in, such as `context7`, starts Mokun's own version. A blocked server is off in the project's connector list; switch it on there to be asked again. The Claude Desktop / Cursor format is accepted:

```json
{
  "mcpServers": {
    "codegraph": {
      "command": "codegraph",
      "args": ["serve", "--mcp"]
    },
    "remote-example": {
      "url": "https://example.com/mcp"
    }
  }
}
```

MCP tools are hot-reloaded when the config changes — no app restart needed. Every MCP tool call asks for approval unless you chose **Always** for it or a permission rule allows it (`mcp__<server>__<tool>`). Explore sub-agents only get MCP tools that declare themselves read-only.

See MCP-Integration.md for full details.
