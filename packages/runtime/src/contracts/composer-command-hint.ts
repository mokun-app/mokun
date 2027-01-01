export type ComposerCommandSurface = "chat" | "code";

/**
 * What a command opens in the client: a settings page of the open project, the agents page,
 * the search over all chats, a new chat, or the composer's own model and context panels.
 */
export type ComposerCommandPage =
  | "hooks"
  | "mcp"
  | "skills"
  | "security"
  | "memory"
  | "agents"
  | "find-chat"
  | "new-chat"
  | "model"
  | "context";

/** The closed set of palette icon keys (`contracts/composer-command-icons.json`). */
export const COMPOSER_COMMAND_ICONS = [
  "calendar",
  "chart",
  "checklist",
  "code",
  "commit",
  "compact",
  "compare",
  "continue",
  "debug",
  "explain",
  "frames",
  "goal",
  "grid",
  "plan",
  "prototype",
  "refactor",
  "report",
  "review",
  "search",
  "security",
  "setup",
  "summary",
  "table",
  "test",
  "tools",
  "verify",
  "skill",
  "command",
  "connection"
] as const;

export type ComposerCommandIcon = (typeof COMPOSER_COMMAND_ICONS)[number];

/** The heading a listed command stands under; the list arrives sorted by it. */
export type ComposerCommandGroup = "recent" | "mokun" | "skills" | "commands" | "connections";

export interface ComposerCommandHint {
  id: string;
  label?: string;
  /**
   * A key, never a glyph name: a client maps it to its own glyph. The runtime sends one on
   * every listed command. `icon` stays unused: clients draw that field as it stands.
   */
  iconKey?: ComposerCommandIcon;
  category?: string;
  /** Set on every listed command (`orderComposerCommands`). */
  group?: ComposerCommandGroup;
  detail?: string;
  preferredTool?: string;
  artifactType?: string;
  instruction?: string;
  source?: "builtin" | "skill" | "mcp-prompt" | "command-file";
  /** `mcp-prompt` entries: the server and prompt template the command renders. */
  mcpServer?: string;
  mcpPrompt?: string;
  skillId?: string;
  reason?: string;
  /** Autocomplete hint for expected arguments, e.g. `[issue-number]`. */
  argumentHint?: string;
  /** Surfaces where this command is offered. Omitted means both. */
  surfaces?: ComposerCommandSurface[];
  /**
   * When true, this is a harness control (`/compact`) — sendComposer must not
   * inject it as model intent; `parseComposerInput` / control handlers own it.
   */
  control?: boolean;
  /** The client opens this page; nothing is sent. Listed only for clients that ask for `pages`. */
  opens?: ComposerCommandPage;
}
