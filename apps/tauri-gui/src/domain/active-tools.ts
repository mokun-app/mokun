/**
 * Settings › Active tools: tolerant reader for the runtime's chat tool catalog
 * (`listChatToolCatalog`) and the pure helpers over it (Swift
 * `ActiveToolsSettingsModel`). The switches live in `AppSettings.chatDisabledTools`.
 */
import { isRecord } from "./is-record.js";
import { formatLocale } from "./ui-locale.js";
import { uiText } from "../i18n/ui-text.js";

export interface ActiveToolView {
  name: string;
  tokens: number;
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
  return { name: value.name, tokens: Math.max(0, Math.round(tokens)) };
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

/** The `chatDisabledTools` of a settings record. */
export function readDisabledTools(settings: Record<string, unknown> | null): string[] {
  const value = settings?.chatDisabledTools;
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

/** The switched-off list after one switch, sorted and de-duplicated so a save is byte-stable. */
export function switchingTool(name: string, on: boolean, disabled: readonly string[]): string[] {
  const next = new Set(disabled);
  if (on) next.delete(name);
  else next.add(name);
  return [...next].sort();
}

/** Schema tokens of the tools still on, and of all listed tools. */
export function tokenTotals(
  groups: readonly ActiveToolGroupView[],
  disabled: readonly string[]
): { on: number; all: number } {
  const off = new Set(disabled);
  let on = 0;
  let all = 0;
  for (const tool of groups.flatMap((group) => group.tools)) {
    all += tool.tokens;
    if (!off.has(tool.name)) on += tool.tokens;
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

/** A group counts as on while none of its tools is switched off. */
export function isGroupOn(group: ActiveToolGroupView, disabled: readonly string[]): boolean {
  const off = new Set(disabled);
  return group.tools.every((tool) => !off.has(tool.name));
}

/** The switched-off list after switching every tool of a group at once. */
export function switchingGroup(
  group: ActiveToolGroupView,
  on: boolean,
  disabled: readonly string[]
): string[] {
  return group.tools.reduce((list, tool) => switchingTool(tool.name, on, list), [...disabled]);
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
