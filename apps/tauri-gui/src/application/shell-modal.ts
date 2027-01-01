/**
 * Shell dialog — replica of Swift `ShellModal` / `CustomizePane`
 * (`MokunApp.swift`). Settings opens as one centered dialog over the
 * still-mounted chat; its second sidebar group holds what the open project
 * decides for itself (these panes, `settings-destination.ts`). Projects and
 * Library are Chat-tab pages (`chat-destination.ts`).
 */

import type { MokunSurfaceMode } from "@mokun/runtime/ipc/browser";
import { uiText } from "../i18n/ui-text.js";

export type CustomizePaneId =
  "memory" | "index" | "mcp" | "skills" | "hooks" | "security" | "docsync";

export type ShellModal = { kind: "settings" };

export interface CustomizePaneEntry {
  id: CustomizePaneId;
  title: string;
  /** Phosphor stand-in for Swift `systemImage`. */
  glyph: string;
  subtitle: string;
}

export const CUSTOMIZE_PANES: Readonly<Record<CustomizePaneId, CustomizePaneEntry>> = {
  memory: {
    id: "memory",
    title: uiText("shell.customize.memory.title"),
    glyph: "brain",
    subtitle: uiText("shell.customize.memory.subtitle")
  },
  index: {
    id: "index",
    title: uiText("shell.customize.index.title"),
    glyph: "magnifying-glass",
    subtitle: uiText("shell.customize.index.subtitle")
  },
  mcp: {
    id: "mcp",
    title: uiText("shell.customize.mcp.title"),
    glyph: "plug",
    subtitle: uiText("shell.customize.mcp.subtitle")
  },
  skills: {
    id: "skills",
    title: uiText("shell.customize.skills.title"),
    glyph: "book-open",
    subtitle: uiText("shell.customize.skills.subtitle")
  },
  hooks: {
    id: "hooks",
    title: uiText("shell.customize.hooks.title"),
    glyph: "lightning",
    subtitle: uiText("shell.customize.hooks.subtitle")
  },
  security: {
    id: "security",
    title: uiText("shell.customize.security.title"),
    glyph: "shield-check",
    subtitle: uiText("shell.customize.security.subtitle")
  },
  docsync: {
    id: "docsync",
    title: uiText("shell.customize.docsync.title"),
    glyph: "file-text",
    subtitle: uiText("shell.customize.docsync.subtitle")
  }
};

const CODE_PANES: readonly CustomizePaneId[] = [
  "memory",
  "index",
  "mcp",
  "skills",
  "hooks",
  "security",
  "docsync"
];

/** A design's panes: it runs no commands of its own and has no libraries to look up. */
export const DESIGN_PANES: readonly CustomizePaneId[] = ["memory", "index", "mcp", "skills"];

/** What a chat project's home holds: a design's panes and what may run in its chats. */
export const CHAT_PANES: readonly CustomizePaneId[] = [...DESIGN_PANES, "security"];

/**
 * What the Settings window's project group is drawn for. The Chat tab has none: a chat project's
 * settings are its home's Settings tab (`project-home.ts`), as are a code workspace's; only the Design tab keeps the group.
 */
export type ProjectGroupSurface = "chat" | "code" | "design";

export function settingsSurfaceOf(state: {
  surface: MokunSurfaceMode;
  designTab: boolean;
}): ProjectGroupSurface {
  return state.surface === "code" ? "code" : state.designTab ? "design" : "chat";
}

/** Swift `CustomizePane.panes(for:)`. */
export function customizePanes(surface: ProjectGroupSurface): CustomizePaneEntry[] {
  const ids = surface === "code" ? CODE_PANES : surface === "design" ? DESIGN_PANES : [];
  return ids.map((id) => CUSTOMIZE_PANES[id]);
}
