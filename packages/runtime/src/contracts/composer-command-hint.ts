export type ComposerCommandSurface = "chat" | "code";

export interface ComposerCommandHint {
  id: string;
  label?: string;
  category?: string;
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
}
