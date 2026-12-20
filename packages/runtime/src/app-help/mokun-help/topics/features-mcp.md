# MCP

MCP servers from `<configDir>/mcp.json` (global) and `.mokun/mcp.json` (project, behind a trust prompt) over stdio or streamable HTTP, with OAuth, elicitation, MCP Apps (`ui://` views) and server prompts as slash commands. Small or pinned servers load with `enable_mcp_server`; the rest are reached through `search_mcp_tools` / `call_mcp_tool`. A connector catalog offers ready-made servers. See MCP Integration.
