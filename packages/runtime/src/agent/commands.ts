import { escapeRegExp } from "../utils/literal-string.js";
import type {
  ComposerCommandHint,
  ComposerCommandSurface
} from "../contracts/composer-command-hint.js";
import {
  type ParsedComposerAction,
  type ComposerControlAction,
  isComposerControlAction,
  type ComposerCommandDefinition,
  COMPOSER_COMMANDS
} from "./composer-command-catalog.js";

const ALL_COMPOSER_SURFACES: readonly ComposerCommandSurface[] = ["chat", "code"];

export function composerCommandSurfaces(
  command: Pick<ComposerCommandDefinition, "surfaces">
): readonly ComposerCommandSurface[] {
  return command.surfaces?.length ? command.surfaces : ALL_COMPOSER_SURFACES;
}

export function composerCommandMatchesSurface(
  command: Pick<ComposerCommandDefinition, "surfaces">,
  surface: ComposerCommandSurface
): boolean {
  return composerCommandSurfaces(command).includes(surface);
}

export function listComposerCommands(
  surface?: ComposerCommandSurface
): ComposerCommandDefinition[] {
  if (!surface) return [...COMPOSER_COMMANDS];
  return COMPOSER_COMMANDS.filter((command) => composerCommandMatchesSurface(command, surface));
}

export function composerCommandById(
  id: string,
  surface?: ComposerCommandSurface
): ComposerCommandDefinition | undefined {
  const normalized = id.trim().replace(/^\//, "").toLowerCase();
  const command = COMPOSER_COMMANDS.find((entry) => entry.id === normalized);
  if (!command) return undefined;
  if (surface && !composerCommandMatchesSurface(command, surface)) return undefined;
  return command;
}

export function composerCommandToHint(command: ComposerCommandDefinition): ComposerCommandHint {
  const surfaces = [...composerCommandSurfaces(command)];
  return {
    id: command.id,
    label: command.label,
    iconKey: command.iconKey,
    category: command.category,
    ...(command.detail ? { detail: command.detail } : {}),
    ...(command.preferredTool ? { preferredTool: command.preferredTool } : {}),
    ...(command.artifactType ? { artifactType: command.artifactType } : {}),
    instruction: command.instruction,
    source: "builtin",
    surfaces,
    ...(command.control ? { control: true } : {}),
    ...(command.opens ? { opens: command.opens } : {})
  };
}

/** A listed row that names no icon of its own gets the one for where it comes from. */
export function withComposerCommandIcon(hint: ComposerCommandHint): ComposerCommandHint {
  if (hint.iconKey) return hint;
  const bySource =
    hint.source === "skill" ? "skill" : hint.source === "mcp-prompt" ? "connection" : "command";
  return { ...hint, iconKey: bySource };
}

export function composerCommandFromInput(
  input: string,
  surface?: ComposerCommandSurface
): ComposerCommandHint | undefined {
  const match = input.trim().match(/^\/([a-z][a-z0-9-]*)(?:\s|$)/i);
  if (!match?.[1]) return undefined;
  const command = composerCommandById(match[1], surface);
  // Control commands are executed by handleSlashCommand — never as model intent.
  // `/goal` is a language-free pin (parseGoalPin / composer chip), not a prompt injection.
  if (!command || command.control || command.id === "goal") return undefined;
  return composerCommandToHint(command);
}

/**
 * Language-free /goal pin. `/goal` at the start is a protocol
 * token, not NLP — remaining text is the real user message.
 */
export function parseGoalPin(input: string): { text: string; goal: boolean } {
  const trimmed = input.trim();
  const match = /^\/goal(?:\s+(.*))?$/is.exec(trimmed);
  if (!match) return { text: input, goal: false };
  return { text: (match[1] ?? "").trim(), goal: true };
}

/**
 * Rehydrate a client-supplied hint against the runtime catalog.
 * Builtin metadata (instruction, preferred tool, surfaces) is owned by
 * COMPOSER_COMMANDS — the GUI must not be a second source of truth.
 * Skill hints pass through unchanged.
 */
export function resolveComposerCommandHint(
  hint: ComposerCommandHint | undefined,
  surface?: ComposerCommandSurface
): ComposerCommandHint | undefined {
  if (!hint?.id) return undefined;
  if (hint.source === "skill") return hint;
  if (hint.source === "mcp-prompt") return parseMcpPromptCommand(`/${hint.id}`)?.hint;
  if (hint.source === "command-file") return hint;
  const definition = composerCommandById(hint.id, surface);
  if (!definition || definition.control) return undefined;
  return composerCommandToHint(definition);
}

/**
 * Resolve a harness control slash (`/clear`, `/compact`) from typed input or an
 * explicit palette hint. Controls never become model-facing command context.
 */
export function resolveComposerControlAction(
  input: string,
  explicitHint?: ComposerCommandHint
): ComposerControlAction | undefined {
  const fromHint = explicitHint?.id?.trim().replace(/^\//, "").toLowerCase();
  if (isComposerControlAction(fromHint)) return fromHint;
  if (explicitHint?.control && isComposerControlAction(explicitHint.id)) {
    return explicitHint.id;
  }
  const parsed = parseComposerInput(input);
  return isComposerControlAction(parsed.type) ? parsed.type : undefined;
}

export function stripComposerCommand(input: string, hint?: ComposerCommandHint): string {
  if (!hint?.id) return input;
  const pattern = new RegExp(`^\\s*/${escapeRegExp(hint.id)}(?:\\s+|$)`, "i");
  return input.replace(pattern, "").trim();
}

/**
 * Leads the context of a command the USER invoked (typed `/whiteboard …`, palette
 * pick, skill slash). That is user evidence, not harness steering: the run entry
 * commits it to history in the user's voice, right before the user message —
 * never to the ephemeral tail, where it was demoted to an `informational_note`
 * (suppressed by any dominant control, first under the byte clamp, collapsed into
 * `[TURN CONTROL CONTEXT]`) while `/command` itself was stripped from the text.
 */
export const COMPOSER_COMMAND_SENTINEL = "[MOKUN COMPOSER COMMAND]";

/**
 * Model-facing context for a composer command the user invoked; it opens with
 * `COMPOSER_COMMAND_SENTINEL` (history). The harness never infers a command
 * from prose.
 */
export function buildComposerCommandContext(hint?: ComposerCommandHint): string | undefined {
  if (!hint?.id) return undefined;
  // Prefer catalog definition for builtins so stale GUI payloads cannot drift.
  const definition =
    hint.source === "skill" || hint.source === "mcp-prompt" || hint.source === "command-file"
      ? undefined
      : composerCommandById(hint.id);
  const resolved = definition ? composerCommandToHint(definition) : hint;
  const label = resolved.label ?? hint.id;
  const category = resolved.category ?? "Command";
  const preferredTool = resolved.preferredTool;
  const artifactType = resolved.artifactType;
  const instruction = resolved.instruction;
  const lines = [
    COMPOSER_COMMAND_SENTINEL,
    `Command: /${hint.id} (${label})`,
    `Category: ${category}`,
    resolved.source ? `Source: ${resolved.source}` : undefined,
    resolved.skillId ? `Skill id: ${resolved.skillId}` : undefined,
    preferredTool ? `Preferred tool: ${preferredTool}` : undefined,
    artifactType ? `Preferred output type: ${artifactType}` : undefined,
    resolved.reason ? `Reason: ${resolved.reason}` : undefined,
    instruction ? `Instruction: ${instruction}` : undefined,
    resolved.source === "skill"
      ? "The user invoked this skill for the message that follows. Apply its injected SKILL.md instructions when they are present in the system prompt."
      : resolved.source === "mcp-prompt" || resolved.source === "command-file"
        ? "The user ran this prompt command; the message that follows is its rendered content. Carry it out."
        : "The user typed this command for the message that follows — it is their explicit choice, not a suggestion. Carry it out instead of asking which output they want; take content and details from their message.",
    "[/MOKUN COMPOSER COMMAND]"
  ].filter((line): line is string => Boolean(line));
  return lines.join("\n");
}

export function parseComposerInput(input: string): ParsedComposerAction {
  const trimmed = input.trim();
  if (!trimmed.startsWith("/")) {
    return { type: "message", payload: trimmed };
  }

  const [rawCommand] = trimmed.slice(1).split(/\s+/);
  const command = rawCommand?.toLowerCase();
  if (command === "clear") {
    return { type: "clear" };
  }
  if (command === "compact") {
    return { type: "compact" };
  }
  return { type: "message", payload: trimmed };
}

/**
 * An MCP prompt template as a slash command — Claude's spelling
 * `/mcp__<server>__<prompt>`. Listed by `listComposerCommands`, rendered by the
 * bridge (`renderPromptCommand`) when the user sends it.
 */
export function mcpPromptCommandHint(prompt: {
  server: string;
  name: string;
  description?: string;
  arguments: string[];
}): ComposerCommandHint {
  return {
    id: `mcp__${prompt.server}__${prompt.name}`,
    label: `${prompt.server}: ${prompt.name}`,
    category: "MCP",
    ...(prompt.description ? { detail: prompt.description } : {}),
    source: "mcp-prompt",
    mcpServer: prompt.server,
    mcpPrompt: prompt.name,
    ...(prompt.arguments.length > 0
      ? { argumentHint: prompt.arguments.map((name) => `[${name}]`).join(" ") }
      : {})
  };
}

const MCP_PROMPT_COMMAND_RE = /^\s*\/mcp__([A-Za-z0-9_-]+?)__([^\s]+)(?:\s+([\s\S]*))?$/;

/** A typed `/mcp__server__prompt words…` → its hint and the words after it. */
export function parseMcpPromptCommand(
  input: string
): { hint: ComposerCommandHint; words: string[] } | undefined {
  const match = MCP_PROMPT_COMMAND_RE.exec(input);
  if (!match) return undefined;
  const [, server, name, rest] = match;
  return {
    hint: mcpPromptCommandHint({ server: server!, name: name!, arguments: [] }),
    words: (rest ?? "").trim().split(/\s+/).filter(Boolean)
  };
}

export type { ComposerCommandHint, ComposerCommandSurface };
