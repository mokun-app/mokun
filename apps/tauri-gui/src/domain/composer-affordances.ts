/**
 * Composer affordance plane — which toolbar controls a surface shows and how
 * platform-gated ones render. Ports Swift `SurfaceModeCapabilities` (composer
 * subset), `ChatThinkingPickerChrome`, `ComposerModelsPopover.displayName` and
 * the slash-palette icon table so the React composer never re-derives them
 * inline. Presentation only: the runtime owns every decision behind them.
 */

import type { ComposerSurface } from "./composer-commands.js";
import { uiText } from "../i18n/ui-text.js";

/**
 * Composer controls per surface. Chat tools are always on (no tool hint),
 * the bottom terminal toggle lives in the titlebar, and the serving-class
 * override lives in provider settings — none of them is a composer control.
 */
export interface ComposerSurfaceControls {
  /** Chat Cowork folder (folder icon + chip; Swift `showsWorkingFolder`). */
  workingFolder: boolean;
  /** Skills + MCP pickers (Swift `showsComposerSkillsAndMcp`). */
  skillsAndMcp: boolean;
  /** Think pill (Swift `showsThinkingControls`). */
  thinking: boolean;
}

export function composerSurfaceControls(surface: ComposerSurface): ComposerSurfaceControls {
  const chat = surface === "chat";
  return {
    workingFolder: chat,
    skillsAndMcp: true,
    thinking: true
  };
}

/**
 * The model chip's thinking half: the name the runtime gives the level the chat runs at; null (no
 * label) while the model offers no levels or neither the levels nor the first snapshot have arrived.
 */
export function thinkingPillLabel(
  mode: string | null | undefined,
  levels: ReadonlyArray<{ id: string; label: string }>
): string | null {
  return levels.find((level) => level.id === mode)?.label ?? null;
}

/** Swift `ChatThinkingPickerChrome.subtitle`. */
export function thinkingSubtitle(mode: string): string {
  switch (mode) {
    case "auto":
      return uiText("app.domain.thinking.subtitle.auto");
    case "fast":
    case "off":
    case "none":
      return uiText("app.domain.thinking.subtitle.off");
    case "deep":
    case "high":
    case "xhigh":
    case "max":
      return uiText("app.domain.thinking.subtitle.deep");
    case "on":
      return uiText("app.domain.thinking.subtitle.on");
    case "low":
    case "minimal":
      return uiText("app.domain.thinking.subtitle.light");
    case "medium":
      return uiText("app.domain.thinking.subtitle.balanced");
    default:
      return uiText("app.domain.thinking.subtitle.provider");
  }
}

/** Swift `ComposerModelsPopover.displayName`: last path component without a weights-file extension. */
export function composerModelDisplayName(model: string): string {
  const slash = Math.max(model.lastIndexOf("/"), model.lastIndexOf("\\"));
  let name = slash >= 0 ? model.slice(slash + 1) : model;
  for (const suffix of [".gguf", ".safetensors"]) {
    if (name.length > suffix.length && name.toLowerCase().endsWith(suffix)) {
      name = name.slice(0, -suffix.length);
    }
  }
  return name.length > 0 ? name : model;
}

/**
 * `.truncationMode(.middle)` for the monospace model label: the Swift pill
 * caps the label at 160pt, which fits 23 monospace caption cells.
 */
export const MODEL_PILL_MAX_CHARS = 23;

/** Monospace cells that fit a model label capped at `maxWidth` px (160 → 23). */
export function modelPillMaxChars(maxWidth: number): number {
  return Math.max(4, Math.floor((maxWidth * MODEL_PILL_MAX_CHARS) / 160));
}

export function middleTruncate(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  if (maxChars <= 1) return "…";
  const keep = maxChars - 1;
  const head = Math.ceil(keep / 2);
  const tail = keep - head;
  return `${text.slice(0, head)}…${tail > 0 ? text.slice(text.length - tail) : ""}`;
}

/** Bundled Phosphor id per runtime icon key (`contracts/composer-command-icons.json`). */
export const COMPOSER_COMMAND_GLYPHS: Readonly<Record<string, string>> = {
  calendar: "calendar",
  chart: "chart-bar",
  checklist: "check-square",
  code: "code",
  command: "command",
  commit: "git-branch",
  compact: "arrows-in",
  compare: "grid-corners",
  connection: "plug",
  continue: "arrow-square-out",
  debug: "bug",
  explain: "chat-circle",
  frames: "grid-corners",
  goal: "target",
  grid: "grid-corners",
  plan: "notebook",
  prototype: "code",
  refactor: "arrows-clockwise",
  report: "file-text",
  review: "seal-check",
  search: "magnifying-glass",
  security: "shield",
  setup: "gear",
  skill: "book",
  summary: "file-text",
  table: "table",
  test: "flask",
  tools: "wrench",
  verify: "shield-check"
};

/** A palette row's glyph: the client's own agent rows, else the runtime's `iconKey`. */
export function composerCommandGlyph(command: { category: string; iconKey?: string }): string {
  if (command.category === "Agent") return "lightning";
  const key = command.iconKey ?? "";
  return (Object.hasOwn(COMPOSER_COMMAND_GLYPHS, key) && COMPOSER_COMMAND_GLYPHS[key]) || "command";
}

/** Group heading for a runtime command category (the category itself stays the match key). */
function commandCategoryTitle(category: string): string {
  switch (category) {
    case "Skill":
      return uiText("app.domain.commands.skill");
    case "Create":
      return uiText("app.domain.commands.create");
    case "Analyze":
      return uiText("app.domain.commands.analyze");
    case "Code":
      return uiText("app.domain.commands.code");
    case "Agent":
      return uiText("agents.mention.group");
    default:
      return category;
  }
}

/** Swift `ComposerCommandPalette.categoryOrder` grouping (+ trailing "Other"). */
export function groupComposerCommands<T extends { category: string }>(
  items: readonly T[]
): Array<{ title: string; items: T[] }> {
  const order = ["Skill", "Create", "Analyze", "Code", "Agent"];
  const groups: Array<{ title: string; items: T[] }> = [];
  const known = new Set<T>();
  for (const category of order) {
    const matches = items.filter((item) => item.category.toLowerCase() === category.toLowerCase());
    if (matches.length === 0) continue;
    for (const match of matches) known.add(match);
    groups.push({ title: commandCategoryTitle(category), items: matches });
  }
  const other = items.filter((item) => !known.has(item));
  if (other.length > 0) groups.push({ title: uiText("app.domain.commands.other"), items: other });
  return groups;
}
