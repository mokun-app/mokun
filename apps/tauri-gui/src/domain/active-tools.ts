/**
 * Settings › Active tools: tolerant reader for the runtime's chat tool catalog
 * (`listChatToolCatalog`) and the pure helpers over it (Swift
 * `ActiveToolsSettingsModel`). The switches live in `AppSettings.chatDisabledTools` and `chatEnabledTools`.
 */
import { isRecord } from "./is-record.js";
import { formatLocale } from "./ui-locale.js";
import { uiText } from "../i18n/ui-text.js";

export interface ActiveToolView {
  name: string;
  tokens: number;
  /** A default chat keeps this tool off the wire until the user switches it on. */
  defaultDeferred: boolean;
}

export interface ActiveToolGroupView {
  id: string;
  /** English label from the runtime; shown only for a group id this build does not know. */
  label: string;
  tools: ActiveToolView[];
}

function readTool(value: unknown): ActiveToolView | null {
  if (!isRecord(value) || typeof value.name !== "string" || value.name.length === 0) return null;
  const tokens =
    typeof value.tokens === "number" && Number.isFinite(value.tokens) ? value.tokens : 0;
  return {
    name: value.name,
    tokens: Math.max(0, Math.round(tokens)),
    defaultDeferred: value.defaultDeferred === true
  };
}

/** A `listChatToolCatalog` result: every switchable tool by group, and the runtime's onboarding choices. */
export interface ActiveToolCatalogView {
  groups: ActiveToolGroupView[];
  /** Empty for a runtime that predates the field. */
  onboarding: ActiveToolGroupView[];
}

function readGroups(value: unknown): ActiveToolGroupView[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((group): ActiveToolGroupView[] => {
    if (!isRecord(group) || typeof group.id !== "string" || !Array.isArray(group.tools)) return [];
    return [
      {
        id: group.id,
        label: typeof group.label === "string" ? group.label : group.id,
        tools: group.tools.flatMap((tool) => {
          const read = readTool(tool);
          return read ? [read] : [];
        })
      }
    ];
  });
}

/** The catalog of a `listChatToolCatalog` result; malformed rows are dropped. */
export function readChatToolCatalog(value: unknown): ActiveToolCatalogView | null {
  if (!isRecord(value) || !Array.isArray(value.groups)) return null;
  return { groups: readGroups(value.groups), onboarding: readGroups(value.onboarding) };
}

/** The two lists a user's choices against the runtime's default pool are stored in. */
export interface ToolSwitches {
  /** Switched off: deferred whatever the default says. */
  disabled: readonly string[];
  /** Switched on: on the wire whatever the default says. */
  enabled: readonly string[];
}

function readStrings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

/** The `chatDisabledTools` and `chatEnabledTools` of a settings record. */
export function readToolSwitches(settings: Record<string, unknown> | null): ToolSwitches {
  return {
    disabled: readStrings(settings?.chatDisabledTools),
    enabled: readStrings(settings?.chatEnabledTools)
  };
}

/** The settings record with both lists replaced. */
export function withToolSwitches(
  settings: Record<string, unknown>,
  switches: ToolSwitches
): Record<string, unknown> {
  return {
    ...settings,
    chatDisabledTools: [...switches.disabled],
    chatEnabledTools: [...switches.enabled]
  };
}

/** A tool is on unless it is deferred: (default pool ∪ switched off) − switched on. */
export function isToolOn(tool: ActiveToolView, switches: ToolSwitches): boolean {
  if (switches.enabled.includes(tool.name)) return true;
  return !tool.defaultDeferred && !switches.disabled.includes(tool.name);
}

/**
 * The lists after one switch, sorted and de-duplicated so a save is byte-stable.
 * Putting a tool back to its default leaves no entry in either list.
 */
export function switchingTool(
  tool: ActiveToolView,
  on: boolean,
  switches: ToolSwitches
): ToolSwitches {
  const disabled = new Set(switches.disabled);
  const enabled = new Set(switches.enabled);
  disabled.delete(tool.name);
  enabled.delete(tool.name);
  if (on && tool.defaultDeferred) enabled.add(tool.name);
  if (!on && !tool.defaultDeferred) disabled.add(tool.name);
  return { disabled: [...disabled].sort(), enabled: [...enabled].sort() };
}

/** Schema tokens of the tools still on, and of all listed tools. */
export function tokenTotals(
  groups: readonly ActiveToolGroupView[],
  switches: ToolSwitches
): { on: number; all: number } {
  let on = 0;
  let all = 0;
  for (const tool of groups.flatMap((group) => group.tools)) {
    all += tool.tokens;
    if (isToolOn(tool, switches)) on += tool.tokens;
  }
  return { on, all };
}

/** "1.2k tokens": thousands with one decimal in the formatting locale. */
export function thousandsOfTokens(tokens: number): string {
  const value = new Intl.NumberFormat(formatLocale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1
  }).format(tokens / 1000);
  return uiText("settings.activeTools.thousandsOfTokens", { value });
}

/** The group's name in the app's language; an id this build does not know shows the runtime's label. */
export function activeToolGroupTitle(group: ActiveToolGroupView): string {
  switch (group.id) {
    case "files":
      return uiText("settings.activeTools.groups.files");
    case "web":
      return uiText("settings.activeTools.groups.web");
    case "artifacts":
      return uiText("settings.activeTools.groups.artifacts");
    case "word":
      return uiText("settings.activeTools.groups.word");
    case "spreadsheets":
      return uiText("settings.activeTools.groups.spreadsheets");
    case "presentations":
      return uiText("settings.activeTools.groups.presentations");
    case "office_edits":
      return uiText("settings.activeTools.groups.officeEdits");
    case "analysis":
      return uiText("settings.activeTools.groups.analysis");
    case "tasks":
      return uiText("settings.activeTools.groups.tasks");
    case "code":
      return uiText("settings.activeTools.groups.code");
    case "integrations":
      return uiText("settings.activeTools.groups.integrations");
    case "whiteboards":
      return uiText("settings.activeTools.groups.whiteboards");
    case "browser":
      return uiText("settings.activeTools.groups.browser");
    default:
      return group.label;
  }
}

/** A group counts as on while all of its tools are on. */
export function isGroupOn(group: ActiveToolGroupView, switches: ToolSwitches): boolean {
  return group.tools.every((tool) => isToolOn(tool, switches));
}

/** The lists after switching every tool of a group at once. */
export function switchingGroup(
  group: ActiveToolGroupView,
  on: boolean,
  switches: ToolSwitches
): ToolSwitches {
  return group.tools.reduce((list, tool) => switchingTool(tool, on, list), switches);
}

/** What an onboarding choice lets Mokun do, in everyday words; null for an id this build does not know. */
export function groupSummary(group: ActiveToolGroupView): string | null {
  switch (group.id) {
    case "word":
      return uiText("onboarding.tools.summaries.word");
    case "spreadsheets":
      return uiText("onboarding.tools.summaries.spreadsheets");
    case "presentations":
      return uiText("onboarding.tools.summaries.presentations");
    case "office_edits":
      return uiText("onboarding.tools.summaries.officeEdits");
    case "whiteboards":
      return uiText("onboarding.tools.summaries.whiteboards");
    case "browser":
      return uiText("onboarding.tools.summaries.browser");
    default:
      return null;
  }
}
