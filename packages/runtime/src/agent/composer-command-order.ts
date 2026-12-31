/** The order and the headings of the slash command list, one for every client. */

import type {
  ComposerCommandGroup,
  ComposerCommandHint,
  ComposerCommandSurface
} from "../contracts/composer-command-hint.js";

/**
 * How many recently used commands lead the list.
 * @provenance design
 */
const RECENT_SHOWN = 3;

/** The kind of built-in command each surface is mostly used for. */
const LEADING_CATEGORY: Readonly<Record<ComposerCommandSurface, string>> = {
  code: "Code",
  chat: "Create"
};

const GROUP_ORDER: readonly ComposerCommandGroup[] = [
  "recent",
  "mokun",
  "skills",
  "commands",
  "connections"
];

function groupOf(hint: ComposerCommandHint): ComposerCommandGroup {
  if (hint.source === "skill") return "skills";
  if (hint.source === "command-file") return "commands";
  return hint.source === "mcp-prompt" ? "connections" : "mokun";
}

/**
 * The recently used commands first, then Mokun's own with the surface's kind ahead, then the
 * skills, the command files and the connections' prompts. Each command is listed once.
 */
export function orderComposerCommands(
  hints: readonly ComposerCommandHint[],
  surface: ComposerCommandSurface,
  recentIds: readonly string[]
): ComposerCommandHint[] {
  const recent = recentIds
    .flatMap((id) => hints.find((hint) => hint.id === id) ?? [])
    .slice(0, RECENT_SHOWN);
  const place = (hint: ComposerCommandHint): number => {
    const leads = hint.source === "builtin" && hint.category === LEADING_CATEGORY[surface];
    return GROUP_ORDER.indexOf(groupOf(hint)) * 2 + (leads ? 0 : 1);
  };
  const rest = hints
    .filter((hint) => !recent.includes(hint))
    .sort((a, b) => place(a) - place(b))
    .map((hint) => ({ ...hint, group: groupOf(hint) }));
  return [...recent.map((hint) => ({ ...hint, group: "recent" as const })), ...rest];
}
