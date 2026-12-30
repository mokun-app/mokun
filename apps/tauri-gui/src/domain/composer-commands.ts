/**
 * Composer slash-command plane. Authority: runtime `agent/commands.ts`
 * (`ComposerCommandHint`) delivered by `listComposerCommands`. The runtime
 * still resolves the leading command on send; the client uses these values
 * only for the palette and to send a precise skill hint.
 * Reference: `Chat/ComposerSlashCommand.swift`.
 */
import { isRecord } from "./is-record.js";

export type ComposerSurface = "chat" | "code";

export interface ComposerCommandView {
  id: string;
  label: string;
  category: string;
  detail: string;
  /** Which glyph the row draws (`contracts/composer-command-icons.json`); a client-built row has none. */
  iconKey?: string;
  preferredTool?: string;
  artifactType?: string;
  source?: string;
  skillId?: string;
  control?: boolean;
  surfaces?: string[];
  /** Typing prefix shown before `id`; absent = `/`. An agent row is `@` (`domain/agent-mention.ts`). */
  sigil?: "@";
}

function readCommand(value: unknown): ComposerCommandView | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || value.id.length === 0) return null;
  return {
    id: value.id,
    label: typeof value.label === "string" && value.label.length > 0 ? value.label : value.id,
    category: typeof value.category === "string" ? value.category : "Command",
    detail: typeof value.detail === "string" ? value.detail : "",
    ...(typeof value.iconKey === "string" ? { iconKey: value.iconKey } : {}),
    ...(typeof value.preferredTool === "string" ? { preferredTool: value.preferredTool } : {}),
    ...(typeof value.artifactType === "string" ? { artifactType: value.artifactType } : {}),
    ...(typeof value.source === "string" ? { source: value.source } : {}),
    ...(typeof value.skillId === "string" ? { skillId: value.skillId } : {}),
    ...(value.control === true ? { control: true } : {}),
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

/** Section order of the palette; categories outside it share one last section. */
export const COMMAND_SECTIONS = ["Skill", "Create", "Analyze", "Code", "Agent"];

/** The command's place in `COMMAND_SECTIONS`, one past its end for the shared last section. */
export function commandSection(category: string): number {
  const at = COMMAND_SECTIONS.findIndex(
    (section) => section.toLowerCase() === category.toLowerCase()
  );
  return at === -1 ? COMMAND_SECTIONS.length : at;
}

/** How closely the command matches the lowercased query, 0 the closest; null when it does not. */
function matchRank(command: ComposerCommandView, needle: string): number | null {
  const name = command.id.toLowerCase();
  if (name === needle) return 0;
  if (name.startsWith(needle)) return 1;
  if (command.label.toLowerCase().startsWith(needle)) return 2;
  const words = `${command.id} ${command.label} ${command.category} ${command.detail}`;
  return words.toLowerCase().includes(needle) ? 3 : null;
}

/**
 * The commands matching `query` in the palette's order (Swift `filtered`). The section with the
 * closest match leads: a typed name is never behind one that only mentions it.
 */
export function filterComposerCommands(
  commands: readonly ComposerCommandView[],
  query: string,
  surface: ComposerSurface
): ComposerCommandView[] {
  const needle = query.trim().toLowerCase();
  const matches = commands
    .filter((command) => isAvailable(command, surface))
    .sort((a, b) => {
      if (a.category !== b.category) return a.category < b.category ? -1 : 1;
      return a.label.toLowerCase() < b.label.toLowerCase() ? -1 : 1;
    })
    .flatMap((command) => {
      const rank = needle.length === 0 ? 0 : matchRank(command, needle);
      return rank === null ? [] : [{ rank, section: commandSection(command.category), command }];
    });
  if (needle.length > 0) {
    matches.sort((a, b) => a.rank - b.rank || (a.command.id < b.command.id ? -1 : 1));
  }
  const closest = new Map<number, number>();
  for (const { section, rank } of matches) {
    closest.set(section, Math.min(rank, closest.get(section) ?? rank));
  }
  const place = (section: number): number => closest.get(section) ?? 0;
  return matches
    .sort((a, b) => place(a.section) - place(b.section) || a.section - b.section)
    .map((entry) => entry.command);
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
