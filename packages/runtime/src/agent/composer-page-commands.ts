/** The slash commands that open a part of the client and send nothing. */

import type { ComposerCommandDefinition } from "./composer-command-catalog.js";

type PageCommand = Pick<ComposerCommandDefinition, "id" | "iconKey" | "label" | "surfaces"> &
  Required<Pick<ComposerCommandDefinition, "detail" | "opens">>;

const PAGES: readonly PageCommand[] = [
  {
    id: "clear",
    iconKey: "command",
    label: "Clear",
    detail: "Start a new chat; this one stays in the list",
    opens: "new-chat"
  },
  {
    id: "resume",
    iconKey: "continue",
    label: "Resume",
    detail: "Find an earlier chat and go on with it",
    opens: "find-chat"
  },
  {
    id: "model",
    iconKey: "tools",
    label: "Model",
    detail: "Pick the model and how much it thinks",
    opens: "model"
  },
  {
    id: "context",
    iconKey: "chart",
    label: "Context",
    detail: "What fills the context window, tokens used",
    opens: "context"
  },
  {
    id: "memory",
    iconKey: "summary",
    label: "Memory",
    detail: "See and edit what Mokun remembers",
    opens: "memory"
  },
  {
    id: "agents",
    iconKey: "command",
    label: "Agents",
    detail: "See, add and edit agents and automations",
    opens: "agents"
  },
  {
    id: "hooks",
    iconKey: "command",
    label: "Hooks",
    detail: "See, allow and switch what runs on its own here",
    opens: "hooks",
    surfaces: ["code"]
  },
  {
    id: "mcp",
    iconKey: "connection",
    label: "Connectors",
    detail: "See, add and switch MCP connectors",
    opens: "mcp"
  },
  {
    id: "skills",
    iconKey: "skill",
    label: "Skills",
    detail: "See, add and switch skills and plugins",
    opens: "skills"
  },
  {
    id: "permissions",
    iconKey: "security",
    label: "Permissions",
    detail: "What runs without asking, rules and sandbox",
    opens: "security",
    surfaces: ["code"]
  }
];

export const PAGE_COMMANDS: readonly ComposerCommandDefinition[] = PAGES.map((command) => ({
  ...command,
  category: "Session",
  control: true,
  instruction: "Opens a part of the app. Not a model instruction."
}));
