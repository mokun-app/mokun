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

/** Catalog ids a legacy level stands for, best first. */
const THINKING_ALIASES: Record<string, readonly string[]> = {
  fast: ["off", "none"],
  deep: ["max", "high", "on"]
};

/**
 * The level a composer shows for the active model: a stored level the model does not offer maps onto its
 * own levels (`fast` / `deep` onto the ends, anything else onto its default), so a chat and a start page
 * name the same level alike (Swift `ThinkingLevelClamp`).
 */
export function clampThinkingMode(
  stored: string | null,
  levels: ReadonlyArray<{ id: string }>,
  defaultLevelId: string
): string | null {
  if (stored === null || levels.length === 0) return stored;
  const ids = levels.map((level) => level.id);
  if (ids.includes(stored)) return stored;
  const alias = THINKING_ALIASES[stored]?.find((id) => ids.includes(id));
  return alias ?? (ids.includes(defaultLevelId) ? defaultLevelId : (ids[0] ?? stored));
}

/** The model chip's thinking half: the level name (short); "Fixed" when the model exposes none. */
export function thinkingPillLabel(
  mode: string | null | undefined,
  levels: ReadonlyArray<{ id: string; label: string }>,
  controllable: boolean
): string {
  if (!controllable) return uiText("composer.thinkingFixed");
  const id = mode ?? "";
  return levels.find((level) => level.id === id)?.label ?? fallbackThinkingLabel(id);
}

function fallbackThinkingLabel(mode: string): string {
  switch (mode) {
    case "fast":
    case "off":
    case "none":
      return uiText("app.domain.thinking.level.off");
    case "deep":
    case "high":
    case "xhigh":
    case "max":
      return uiText("app.domain.thinking.level.deep");
    case "on":
      return uiText("app.domain.thinking.level.on");
    case "low":
      return uiText("app.domain.thinking.level.low");
    case "medium":
      return uiText("app.domain.thinking.level.medium");
    case "minimal":
      return uiText("app.domain.thinking.level.minimal");
    default:
      return uiText("app.domain.thinking.level.auto");
  }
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

/** Swift `ComposerSlashCommand.defaultIcon` mapped onto bundled Phosphor ids. */
export function composerCommandGlyph(command: {
  id: string;
  category: string;
  source?: string;
  artifactType?: string;
}): string {
  if (command.source === "skill") return "book";
  if (command.category === "Agent") return "lightning";
  switch (command.artifactType) {
    case "dashboard":
      return "chart-bar";
    case "planner":
      return "calendar";
    case "tracker":
      return "check-square";
    case "whiteboard":
    case "inline-widget":
    case "inline-table":
    case "comparison":
      return "grid-corners";
    default:
      break;
  }
  const byId: Record<string, string> = {
    compact: "arrows-in",
    research: "magnifying-glass",
    report: "file-text",
    review: "seal-check",
    debug: "bug",
    fix: "wrench",
    test: "flask",
    verify: "shield-check",
    security: "shield",
    commit: "git-branch",
    plan: "notebook",
    handoff: "arrow-square-out",
    dashboard: "chart-bar",
    planner: "calendar",
    tracker: "check-square",
    whiteboard: "grid-corners",
    widget: "grid-corners",
    table: "table",
    compare: "grid-corners",
    artifact: "code",
    prototype: "code",
    summarize: "file-text",
    explain: "chat-circle"
  };
  return byId[command.id] ?? (command.category === "Code" ? "code" : "command");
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
