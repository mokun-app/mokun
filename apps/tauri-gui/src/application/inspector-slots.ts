/**
 * The inspector's slots. Code keeps four fixed ones — Folder · Changes · Sub-Agents · Background,
 * no Overview — Chat three: Overview · Folder · Sub-Agents, with Background after them only while
 * the session has background shell work and no Changes at all. A fixed slot without content keeps
 * its place, disabled, with the reason as its help text; the tab strip and the narrow rail read
 * the same list.
 */

import { isRecord } from "../domain/is-record.js";
import { uiText } from "../i18n/ui-text.js";

/** `runlog` is the persisted id of the Background slot (the shell's background tasks). */
export type InspectorPanel = "overview" | "folder" | "changes" | "agents" | "runlog";

/** Every persisted slot id; a surface offers a subset (`inspectorSlotPanels`). */
export const INSPECTOR_SLOTS: ReadonlyArray<InspectorPanel> = [
  "overview",
  "folder",
  "changes",
  "agents",
  "runlog"
];

const CODE_SLOTS: ReadonlyArray<InspectorPanel> = ["folder", "changes", "agents", "runlog"];

/** The slot's name in the UI language. */
export function inspectorPanelLabel(panel: InspectorPanel): string {
  return uiText(`inspector.panels.${panel}`);
}

export interface InspectorTabAvailability {
  /** The explorer has a folder: Code its workspace, Chat the attached working folder. */
  folderAvailable: boolean;
  /** The workspace is a git repository (Code only; Chat has no Changes slot). */
  gitAvailable: boolean;
  /** The session started sub-agents (live roster or a run record). */
  agentsAvailable: boolean;
  /** The session ran shell work: Background has something to list. */
  runLogAvailable: boolean;
}

export type InspectorSurface = "chat" | "code";

/** The slots a surface offers, in order: Chat has no Changes, and Background only with shell work. */
export function inspectorSlotPanels(
  surface: InspectorSurface,
  availability: InspectorTabAvailability
): ReadonlyArray<InspectorPanel> {
  if (surface === "code") return CODE_SLOTS;
  return availability.runLogAvailable
    ? ["overview", "folder", "agents", "runlog"]
    : ["overview", "folder", "agents"];
}

/** The offered slots with content; Overview (Chat) always. */
export function enabledInspectorPanels(
  availability: InspectorTabAvailability,
  surface: InspectorSurface
): ReadonlyArray<InspectorPanel> {
  return inspectorSlotPanels(surface, availability).filter((panel) => {
    switch (panel) {
      case "overview":
        return true;
      case "folder":
        return availability.folderAvailable;
      case "changes":
        return availability.gitAvailable;
      case "agents":
        return availability.agentsAvailable;
      case "runlog":
        return availability.runLogAvailable;
    }
  });
}

/**
 * The slot to show: the remembered one while it is enabled, otherwise the surface default (Code
 * Folder, Chat Overview), which the surface always offers.
 */
export function resolveInspectorPanel(
  stored: InspectorPanel | null,
  enabled: ReadonlyArray<InspectorPanel>,
  surface: InspectorSurface
): InspectorPanel {
  if (stored !== null && enabled.includes(stored)) return stored;
  return surface === "code" ? "folder" : "overview";
}

/** Why a slot is disabled, in the UI language; null for Overview, which is never disabled. */
export function inspectorSlotReason(
  panel: InspectorPanel,
  surface: InspectorSurface
): string | null {
  switch (panel) {
    case "overview":
      return null;
    case "folder":
      return uiText(
        surface === "code" ? "inspector.explorer.noWorkspace" : "inspector.slot.noFolder"
      );
    case "changes":
      return uiText("inspector.slot.noRepo");
    case "agents":
      return uiText("inspector.slot.noAgents");
    case "runlog":
      return uiText("inspector.slot.noBackground");
  }
}

export interface InspectorSlot {
  panel: InspectorPanel;
  label: string;
  enabled: boolean;
  /** Help text of a disabled slot. */
  reason: string | null;
  selected: boolean;
}

/** The surface's slots in order, with the shown one marked. */
export function inspectorSlots(
  availability: InspectorTabAvailability,
  surface: InspectorSurface,
  stored: InspectorPanel | null
): InspectorSlot[] {
  const enabled = enabledInspectorPanels(availability, surface);
  const shown = resolveInspectorPanel(stored, enabled, surface);
  return inspectorSlotPanels(surface, availability).map((panel) => {
    const isEnabled = enabled.includes(panel);
    return {
      panel,
      label: inspectorPanelLabel(panel),
      enabled: isEnabled,
      reason: isEnabled ? null : inspectorSlotReason(panel, surface),
      selected: panel === shown
    };
  });
}

function isShellRow(message: unknown): boolean {
  return (
    isRecord(message) &&
    message.role === "tool" &&
    typeof message.toolName === "string" &&
    message.toolName.toLowerCase().startsWith("shell_")
  );
}

/** The transcript ran shell work (`shell_*` tool rows) — keeps an empty chat's inspector closed. */
export function sessionHasShellWork(messages: unknown): boolean {
  return Array.isArray(messages) && messages.some(isShellRow);
}

/** Background has something to list: a task the runtime lists, or run entries in the transcript. */
export function backgroundSlotAvailable(listedTasks: number, messages: unknown): boolean {
  return listedTasks > 0 || sessionHasShellWork(messages);
}
