/**
 * Composer affordance plane — which toolbar controls a surface shows and how
 * platform-gated ones render. Ports Swift `SurfaceModeCapabilities` (composer
 * subset), `ChatThinkingPickerChrome`, `ComposerModelsPopover.displayName` and
 * the slash-palette headings so the React composer never re-derives them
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

/** The heading of a command group; null for rows under none. */
function commandGroupTitle(group: string | undefined): string | null {
  switch (group) {
    case "recent":
      return uiText("app.domain.commands.recent");
    case "mokun":
      return "Mokun";
    case "skills":
      return uiText("app.domain.commands.skills");
    case "commands":
      return uiText("app.domain.commands.commands");
    case "connections":
      return uiText("app.domain.commands.connections");
    case "agents":
      return uiText("agents.mention.group");
    default:
      return null;
  }
}

/** The palette's sections: neighbours of one group under its heading. */
export function groupComposerCommands<T extends { id: string; group?: string }>(
  items: readonly T[]
): Array<{ title: string | null; items: T[] }> {
  const sections: Array<{ title: string | null; items: T[] }> = [];
  for (const item of items) {
    const title = commandGroupTitle(item.group);
    const last = sections.at(-1);
    if (last && last.title === title) last.items.push(item);
    else sections.push({ title, items: [item] });
  }
  return sections;
}
