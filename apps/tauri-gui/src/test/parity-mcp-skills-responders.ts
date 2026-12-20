/** Scripted MCP server, connector catalog and skill responders for the parity boot. */

import { PARITY_MCP_CONNECTOR_ICONS } from "./parity-mcp-icons.js";
import type { ParityScripted } from "./parity-session-responders.js";

/* Swift 11-mcp reference: 6 enabled / 8 total. Top six match the
   capture viewport (playwright+workspace off); two more enabled servers
   sit below the list fold while connectors stay pinned. */
const PARITY_MCP_SERVERS = [
  {
    name: "playwright",
    transport: "stdio",
    command: "npx @playwright/mcp@latest",
    enabled: false,
    scope: "global",
    bundled: false,
    connected: false
  },
  {
    name: "workspace",
    transport: "streamable-http",
    url: "http://localhost:8000/mcp",
    enabled: false,
    scope: "global",
    bundled: false,
    connected: false
  },
  {
    name: "wikipedia",
    transport: "stdio",
    command: "wikipedia-mcp",
    enabled: true,
    scope: "global",
    bundled: true,
    connected: true
  },
  {
    name: "context7",
    transport: "stdio",
    command: "context7-mcp",
    enabled: true,
    scope: "global",
    bundled: true,
    /* Swift `isCodeOnlyBundled` → "CODE" capsule in the reference. */
    surfaces: ["code"],
    connected: true
  },
  {
    name: "activitypub",
    transport: "stdio",
    command: "npx -y activitypub-mcp",
    enabled: true,
    scope: "global",
    bundled: false,
    connected: true
  },
  {
    name: "plausible",
    transport: "stdio",
    command: "node /Users/dev/Developer/analytics-mcp/dist/index.js",
    enabled: true,
    scope: "global",
    bundled: false,
    connected: true
  },
  {
    name: "filesystem",
    transport: "stdio",
    command: "npx -y @modelcontextprotocol/server-filesystem",
    enabled: true,
    scope: "global",
    bundled: false,
    connected: true
  },
  {
    name: "fetch",
    transport: "stdio",
    command: "npx -y @modelcontextprotocol/server-fetch",
    enabled: true,
    scope: "global",
    bundled: false,
    connected: true
  }
];

/* Swift 13-skills reference list. */
const PARITY_SKILLS = [
  {
    id: "agent-development",
    name: "Agent Development",
    description:
      'This skill should be used when the user asks to "create an agent", "add an agent", "write a subagent", "agent frontmatter", "when to use description", "agent examples", "agent tools", "agent colors", "autonomous agent", or needs guidance on agent structure, system prompts, triggering conditions, or agent development best practices for Claude Code plugins.'
  },
  {
    id: "archify",
    name: "archify",
    description:
      "Create polished, validated architecture, workflow, sequence, data-flow, and lifecycle/state diagrams as explorable standalone HTML with inline SVG, dark/light themes, optional trace motion, and PNG/JPEG/WebP/SVG/WebM export. Accept plain-language requirements or pasted Mermaid flowchart, sequenceDiagram, and stateDiagram-v2 sources."
  },
  {
    id: "claude-automation-recommender",
    name: "claude-automation-recommender",
    description:
      "Analyze a codebase and recommend Claude Code automations (hooks, subagents, skills, plugins, MCP servers). Use when user asks for automation recommendations, wants to optimize their Claude Code setup, mentions improving Claude Code workflows, asks how to first set up Claude Code for a project, or wants to know what Claude Code features they should use."
  },
  {
    id: "claude-md-improver",
    name: "claude-md-improver",
    description:
      'Audit and improve CLAUDE.md files in repositories. Use when user asks to check, audit, update, improve, or fix CLAUDE.md files. Scans for all CLAUDE.md files, evaluates quality against templates, outputs quality report, then makes targeted updates. Also use when the user mentions "CLAUDE.md maintenance" or "project memory optimization".'
  },
  {
    id: "command-development",
    name: "Command Development",
    description:
      'This skill should be used when the user asks to "create a slash command", "add a command", "write a custom command", "define command arguments", "use command frontmatter", "organize commands", "create command with file references", "interactive command", "use AskUserQuestion in command", or needs guidance on slash command structure.'
  },
  {
    id: "example-skill",
    name: "example-skill",
    description:
      'This skill should be used when the user asks to "demonstrate a skill", "show the skill format", "scaffold an example skill", or needs a reference layout for SKILL.md frontmatter, bundled resources, and packaging a skill for distribution.'
  }
];

export function registerMcpSkillResponders(scripted: ParityScripted): void {
  scripted.respondOk("listMcpServers", () => ({ servers: structuredClone(PARITY_MCP_SERVERS) }));
  scripted.respondOk("listMcpConnectorCatalog", () => ({
    connectors: [
      ["github", "GitHub", "Repos, issues, PRs, and Actions"],
      ["gitlab", "GitLab", "Issues, merge requests, and CI"],
      ["linear", "Linear", "Issues, projects, and cycles"],
      ["notion", "Notion", "Pages and databases"],
      ["slack", "Slack", "Channels, search, and messages"],
      ["atlassian", "Atlassian", "Jira and Confluence Cloud"],
      ["sentry", "Sentry", "Errors, traces, and releases"],
      ["stripe", "Stripe", "Customers, invoices, and payments"],
      ["square", "Square", "Payments, catalog, and orders"],
      ["figma", "Figma", "Files, components, and design context"],
      ["canva", "Canva", "Designs, assets, and brand kits"],
      ["miro", "Miro", "Boards and collaboration"]
    ].map(([id = "", title = "", subtitle = ""]) => ({
      id,
      title,
      subtitle,
      vendor: title,
      auth: "oauth",
      kind: "remote",
      iconSvg: PARITY_MCP_CONNECTOR_ICONS[id],
      json: JSON.stringify({ mcpServers: { [id]: { url: `https://${id}.example.invalid/mcp` } } })
    }))
  }));
  scripted.respondOk("listSkills", () => ({
    skills: PARITY_SKILLS.map((skill) => ({ ...structuredClone(skill), scope: "global" }))
  }));
  scripted.respondOk("setSkillEnabled", () => ({ success: true }));
}
