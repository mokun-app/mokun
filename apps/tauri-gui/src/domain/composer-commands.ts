/**
 * Composer slash-command plane. Authority: runtime `agent/commands.ts`
 * (`ComposerCommandHint`) delivered by `listComposerCommands`. The runtime
 * still resolves the leading command on send; the client uses these values
 * only for the palette and to send a precise skill hint.
 * Reference: `Chat/ComposerSlashCommand.swift`.
 */
import { isRecord } from "./is-record.js";

export type ComposerSurface = "chat" | "code";

/** What a command can open (runtime `ComposerCommandPage`). */
const PAGES = [
  "hooks",
  "mcp",
  "skills",
  "security",
  "memory",
  "agents",
  "find-chat",
  "new-chat",
  "model",
  "context"
] as const;
export type ComposerCommandPage = (typeof PAGES)[number];

export interface ComposerCommandView {
  id: string;
  label: string;
  category: string;
  detail: string;
  /** The heading the runtime sorted the row under (`agents` for the client's own rows); none in a search. */
  group?: string;
  /** What to write after it, as the command's author put it: `[number]`. */
  argumentHint?: string;
  preferredTool?: string;
  artifactType?: string;
  source?: string;
  skillId?: string;
  control?: boolean;
  /** Opens this page instead of leading a message. */
  opens?: ComposerCommandPage;
  surfaces?: string[];
  /** Typing prefix shown before `id`; absent = `/`. An agent row is `@` (`domain/agent-mention.ts`). */
  sigil?: "@";
}

function readCommand(value: unknown): ComposerCommandView | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || value.id.length === 0) return null;
  const opens = PAGES.find((page) => page === value.opens);
  return {
    id: value.id,
    label: typeof value.label === "string" && value.label.length > 0 ? value.label : value.id,
    category: typeof value.category === "string" ? value.category : "Command",
    detail: typeof value.detail === "string" ? value.detail : "",
    ...(typeof value.group === "string" ? { group: value.group } : {}),
    ...(typeof value.argumentHint === "string" ? { argumentHint: value.argumentHint } : {}),
    ...(typeof value.preferredTool === "string" ? { preferredTool: value.preferredTool } : {}),
    ...(typeof value.artifactType === "string" ? { artifactType: value.artifactType } : {}),
    ...(typeof value.source === "string" ? { source: value.source } : {}),
    ...(typeof value.skillId === "string" ? { skillId: value.skillId } : {}),
    ...(value.control === true ? { control: true } : {}),
    ...(opens ? { opens } : {}),
    ...(Array.isArray(value.surfaces)
      ? { surfaces: value.surfaces.filter((entry): entry is string => typeof entry === "string") }
      : {})
  };
}

export function readComposerCommands(value: unknown): ComposerCommandView[] {
  if (!isRecord(value) || !Array.isArray(value.commands)) return [];
  const commands: ComposerCommandView[] = [];
  for (const entry of value.commands) {
    const parsed = readCommand(entry);
    if (parsed) commands.push(parsed);
  }
  return commands;
}

function isAvailable(command: ComposerCommandView, surface: ComposerSurface): boolean {
  const allowed = command.surfaces;
  if (!allowed || allowed.length === 0) return true;
  return allowed.some((entry) => entry.toLowerCase() === surface);
}

/** How closely the command's name matches the lowercased query, 0 the closest; null when it does not. */
function nameRank(command: ComposerCommandView, needle: string): number | null {
  const name = command.id.toLowerCase();
  if (name === needle) return 0;
  if (name.startsWith(needle)) return 1;
  return name.includes(needle) ? 2 : null;
}

/**
 * The commands for `query` (Swift `filtered`): all of them in the runtime's order without one,
 * else those whose name matches, the closest first and under no heading. Only when no name
 * matches do the descriptions count.
 */
export function filterComposerCommands(
  commands: readonly ComposerCommandView[],
  query: string,
  surface: ComposerSurface
): ComposerCommandView[] {
  const needle = query.trim().toLowerCase();
  const offered = commands.filter((command) => isAvailable(command, surface));
  if (needle.length === 0) return offered;
  const bare = offered.map(({ group: _heading, ...command }) => command);
  const named = bare.flatMap((command) => {
    const rank = nameRank(command, needle);
    return rank === null ? [] : [{ rank, command }];
  });
  if (named.length > 0) {
    return named.sort((a, b) => a.rank - b.rank).map((entry) => entry.command);
  }
  return bare.filter((command) =>
    `${command.label} ${command.detail}`.toLowerCase().includes(needle)
  );
}

/**
 * The active slash query, or null when the palette should be hidden. Only a
 * draft whose first line is `/` with no whitespace yet counts (once the user
 * types arguments the command is chosen).
 */
export function slashQuery(text: string): string | null {
  if (!text.startsWith("/")) return null;
  const rest = text.slice(1);
  if (/[\s]/.test(rest)) return null;
  return rest;
}

/** The leading `/command` of a draft, or null. */
export function leadingCommand(
  text: string,
  commands: readonly ComposerCommandView[]
): ComposerCommandView | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith("/")) return null;
  const id = trimmed.slice(1).split(/[\s\n]/, 1)[0] ?? "";
  if (id.length === 0) return null;
  return commands.find((command) => command.id.toLowerCase() === id.toLowerCase()) ?? null;
}

/** The page a draft asks for: a command that opens one, with nothing written after it. */
export function pageOfDraft(
  text: string,
  commands: readonly ComposerCommandView[]
): ComposerCommandPage | undefined {
  const command = leadingCommand(text, commands);
  return command && text.trim().length === command.id.length + 1 ? command.opens : undefined;
}

/**
 * What rides along with a composer send: the leading slash command and the
 * session's MCP pins. The one builder behind the composer and the follow-up
 * chips; `undefined` when nothing rides along.
 */
export function composerSendOptions(
  text: string,
  commands: readonly ComposerCommandView[],
  chatMcpServers: readonly string[]
): { commandHint?: ComposerCommandView; chatMcpServers?: string[] } | undefined {
  const commandHint = leadingCommand(text, commands) ?? undefined;
  const options = {
    ...(commandHint ? { commandHint } : {}),
    ...(chatMcpServers.length > 0 ? { chatMcpServers: [...chatMcpServers] } : {})
  };
  return Object.keys(options).length > 0 ? options : undefined;
}

/**
 * Make a selected command lead the draft, ready for arguments: it completes a
 * typed `/name`, replaces a leading command, or goes in front of ordinary text.
 */
export function insertCommand(draft: string, commandId: string): string {
  const typed = draft.startsWith("/") ? draft.slice(1) : null;
  const afterCommand = typed === null ? "" : (typed.split(/[\s\n]/, 1)[0] ?? "");
  const remainder = (typed === null ? draft : typed.slice(afterCommand.length)).replace(/^\s*/, "");
  return `/${commandId}${remainder.length > 0 ? ` ${remainder}` : " "}`;
}
