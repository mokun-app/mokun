/**
 * The palette's row list (pure): the runtime's groups capped for the "All"
 * tab with a "Show all N" row each, the client's own groups (commands,
 * automations, settings, "Ask Mokun") around them, and everything a row says
 * about itself — glyph, tags, secondary line, time. One flat list, so the
 * keyboard moves through it as one. Never re-ranks hits.
 * Swift twin: `GlobalSearchPalette` (Views/ShellModal.swift).
 */

import { artifactKindIcon, artifactKindOf, artifactKindTint } from "../../domain/artifact-kind.js";
import type { AgentView } from "../../domain/agents.js";
import type { WorkspaceTextMatches } from "../../domain/workspace-text-search.js";
import { titleEchoLength } from "../../domain/plain-preview.js";
import { formatLocale } from "../../domain/ui-locale.js";
import { uiText } from "../../i18n/ui-text.js";
import type { TintKey } from "../../ui/theme/tokens.js";
import { sessionDateLabel } from "../sessions/session-date-label.js";
import type { SettingRef } from "./search-palette-extras.js";
import type {
  HighlightRange,
  PaletteCommand,
  SearchHit,
  SearchResult,
  SearchScope
} from "./search-palette-model.js";

/** The runtime's groups; the rest are the client's own. */
export type SearchGroup =
  "commands" | "chats" | "projects" | "artifacts" | "automations" | "settings" | "ask" | "lines";

type RuntimeGroup = "chats" | "projects" | "artifacts";

export type PaletteRow =
  | { key: string; group: "commands"; command: PaletteCommand }
  | { key: string; group: RuntimeGroup; hit: SearchHit }
  | { key: string; group: "automations"; agent: AgentView }
  | { key: string; group: "settings"; setting: SettingRef }
  | { key: string; group: "ask"; query: string }
  /** A line of a project file holding the query. */
  | {
      key: string;
      group: "lines";
      path: string;
      line: number;
      text: string;
      ranges: HighlightRange[];
    }
  /** "Show all N chats": switches to that kind's tab. */
  | { key: string; group: "more"; target: RuntimeGroup; total: number; atLeast: boolean };

/** Rows per runtime group on the "All" tab. @provenance design */
const GROUP_CAP = 5;

/** The kind tab a runtime group belongs to. */
export const GROUP_KIND: Readonly<Record<RuntimeGroup, SearchHit["kind"]>> = {
  chats: "chat",
  projects: "project",
  artifacts: "artifact"
};

export interface LayoutInput {
  result: SearchResult;
  commands: readonly PaletteCommand[];
  automations: readonly AgentView[];
  settings: readonly SettingRef[];
  /** The query an "Ask Mokun" row would start a chat with; null: no such row. */
  askQuery: string | null;
  /** The "All" tab: groups are capped and point to their tab. */
  capped: boolean;
}

function groupRows(
  group: RuntimeGroup,
  hits: readonly SearchHit[],
  input: LayoutInput
): PaletteRow[] {
  const { result, capped } = input;
  const shown = capped ? hits.slice(0, GROUP_CAP) : hits;
  const rows: PaletteRow[] = shown.map((hit) => ({
    key: `${GROUP_KIND[group]}:${hit.id}`,
    group,
    hit
  }));
  if (!capped) return rows;
  const kind = GROUP_KIND[group];
  const known = result.totals?.[kind];
  const total = known ?? hits.length;
  if (total <= shown.length) return rows;
  // Without a total (an older runtime) the listing itself is all that is known: more may follow.
  const atLeast =
    known === undefined || (result.totalsAtLeast ?? []).some((entry) => entry === kind);
  return [...rows, { key: `more:${group}`, group: "more", target: group, total, atLeast }];
}

/** Commands lead (a named command is the clearest intent), then the runtime's groups, then the client's own. */
export function paletteRows(input: LayoutInput): PaletteRow[] {
  const { result } = input;
  return [
    ...input.commands.map((command) => ({
      key: `command:${command.id}`,
      group: "commands" as const,
      command
    })),
    ...groupRows("chats", result.chats, input),
    ...groupRows("projects", result.projects, input),
    ...groupRows("artifacts", result.artifacts, input),
    ...input.automations.map((agent) => ({
      key: `automation:${agent.source}:${agent.homeProjectId ?? ""}:${agent.name}`,
      group: "automations" as const,
      agent
    })),
    ...input.settings.map((setting) => ({
      key: `setting:${setting.id}`,
      group: "settings" as const,
      setting
    })),
    ...(input.askQuery ? [{ key: "ask", group: "ask" as const, query: input.askQuery }] : [])
  ];
}

/** Neighbouring matched characters as one span. */
function spans(positions: readonly number[]): HighlightRange[] {
  const ranges: Array<[number, number]> = [];
  for (const at of positions) {
    const last = ranges[ranges.length - 1];
    if (last && last[1] === at) last[1] = at + 1;
    else ranges.push([at, at + 1]);
  }
  return ranges;
}

/** The "In files" tab: one row per matching line, in the runtime's order. */
export function lineRows(found: WorkspaceTextMatches): PaletteRow[] {
  return found.files.flatMap(({ path, matches }) =>
    matches.map(({ line, text, positions }) => ({
      key: `line:${path}:${line}`,
      group: "lines" as const,
      path,
      line,
      text,
      ranges: spans(positions)
    }))
  );
}

/** The group a row sits under: a "Show all" row closes the group it belongs to. */
export function rowGroup(row: PaletteRow): SearchGroup {
  return row.group === "more" ? row.target : row.group;
}

/** The runtime hit a row stands for. */
export function rowHit(row: PaletteRow | undefined): SearchHit | null {
  return row && (row.group === "chats" || row.group === "projects" || row.group === "artifacts")
    ? row.hit
    : null;
}

/** The group header; the "Ask Mokun" row has none. */
export function groupTitle(group: SearchGroup, emptyQuery: boolean): string | null {
  switch (group) {
    case "commands":
      return uiText("nav.search.groups.commands");
    case "chats":
      return uiText(emptyQuery ? "nav.search.groups.recentChats" : "nav.search.groups.chats");
    case "projects":
      return uiText("nav.search.groups.projects");
    case "artifacts":
      return uiText("nav.search.groups.files");
    case "automations":
      return uiText("agents.page.title");
    case "settings":
      return uiText("nav.search.groups.settings");
    case "ask":
    case "lines":
      return null;
  }
}

/** ⌘1 / ⌘2 / ⌘3: the first row of Chats / Projects / Files (-1 when the group is empty). */
export const GROUP_JUMP_KEYS: Readonly<Record<string, SearchGroup>> = {
  "1": "chats",
  "2": "projects",
  "3": "artifacts"
};

export function firstRowOf(rows: readonly PaletteRow[], group: SearchGroup): number {
  return rows.findIndex((row) => rowGroup(row) === group && row.group !== "more");
}

export interface RowGlyph {
  glyph: string;
  tint: TintKey;
  /** Projects and files sit on a tile; the rest are a plain glyph. */
  tile: boolean;
}

/** The row's glyph: chat bubble, the project's own icon, the file's kind, the group's own. */
export function rowGlyph(row: PaletteRow): RowGlyph | null {
  switch (row.group) {
    case "commands":
      return { glyph: row.command.glyph, tint: "accent", tile: false };
    case "automations":
      return { glyph: "lightning", tint: "accent", tile: false };
    case "settings":
      return { glyph: "gear", tint: "accent", tile: false };
    case "ask":
      return { glyph: "sparkle", tint: "accent", tile: false };
    case "more":
      return null;
    case "lines": {
      const kind = artifactKindOf(row.path);
      return { glyph: artifactKindIcon(kind), tint: artifactKindTint(kind), tile: true };
    }
    case "chats":
      return { glyph: "chat-circle", tint: "accent", tile: false };
    case "projects":
      return { glyph: row.hit.icon ?? "folder", tint: "accent", tile: true };
    case "artifacts": {
      const kind = artifactKindOf(row.hit.path ?? row.hit.title);
      return { glyph: artifactKindIcon(kind), tint: artifactKindTint(kind), tile: true };
    }
  }
}

export type RowTag = "related" | "design" | "archived" | "paused" | "running";

/** The quiet tags after a row's title; "archived" only where the scope does not already say it. */
export function rowTags(row: PaletteRow, scope: SearchScope): RowTag[] {
  if (row.group === "automations") {
    const { agent } = row;
    if (agent.paused) return ["paused"];
    return agent.waiting || agent.lastRun?.status === "running" ? ["running"] : [];
  }
  const hit = rowHit(row);
  if (!hit) return [];
  return [
    ...(hit.kind === "chat" && hit.matchType === "semantic" ? (["related"] as const) : []),
    ...(hit.design ? (["design"] as const) : []),
    ...(hit.kind === "chat" && hit.archived && scope !== "archived" ? (["archived"] as const) : [])
  ];
}

export function rowTitle(row: PaletteRow): string {
  switch (row.group) {
    case "commands":
      return row.command.title;
    case "automations":
      return row.agent.title;
    case "settings":
      return row.setting.title;
    case "ask":
      return uiText("nav.search.ask", { query: row.query });
    case "more":
      return moreLabel(row);
    case "lines":
      return row.text;
    default:
      return row.hit.title;
  }
}

export function rowTitleRanges(row: PaletteRow): readonly HighlightRange[] | undefined {
  return row.group === "lines" ? row.ranges : rowHit(row)?.titleRanges;
}

const MORE_ALL_KEY = {
  chats: "nav.search.showAllChats",
  projects: "nav.search.showAllProjects",
  artifacts: "nav.search.showAllFiles"
} as const;

const MORE_LOWER_BOUND_KEY = {
  chats: "nav.search.showMoreChats",
  projects: "nav.search.showMoreProjects",
  artifacts: "nav.search.showMoreFiles"
} as const;

function moreLabel(row: Extract<PaletteRow, { group: "more" }>): string {
  return row.atLeast
    ? uiText(MORE_LOWER_BOUND_KEY[row.target])
    : uiText(MORE_ALL_KEY[row.target], { count: row.total });
}

/** The secondary line: an optional lead (the project, medium weight) and a text with its matched spans. */
export interface RowDetail {
  lead?: string;
  text?: string;
  ranges?: readonly HighlightRange[];
}

/** The snippet and its ranges without a leading repeat of the title (the row's first line says it). */
function snippetWithoutTitle(hit: SearchHit): Pick<RowDetail, "text" | "ranges"> {
  const cut = titleEchoLength(hit.subtitle, hit.title);
  const text = hit.subtitle.slice(cut);
  if (text === "") return {};
  if (!hit.subtitleRanges) return { text };
  const ranges = hit.subtitleRanges
    .filter(([, to]) => to > cut)
    .map(([from, to]): HighlightRange => [Math.max(from, cut) - cut, to - cut]);
  return ranges.length > 0 ? { text, ranges } : { text };
}

function chatDetail(hit: SearchHit, scope: SearchScope): RowDetail {
  return {
    ...(hit.projectName && scope !== "workspace" ? { lead: hit.projectName } : {}),
    ...snippetWithoutTitle(hit)
  };
}

function hitDetail(hit: SearchHit, scope: SearchScope): RowDetail {
  switch (hit.kind) {
    case "chat":
      return chatDetail(hit, scope);
    case "project":
      return hit.subtitle
        ? {
            text: hit.subtitle,
            ...(hit.subtitleRanges ? { ranges: hit.subtitleRanges } : {})
          }
        : hit.chatCount !== undefined && hit.chatCount > 0
          ? { text: uiText("nav.search.chats", { count: hit.chatCount }) }
          : {};
    case "artifact":
      if (hit.area === "workspace") {
        return {
          ...(hit.projectName ? { lead: hit.projectName } : {}),
          ...(hit.subtitle ? { text: hit.subtitle } : {}),
          ...(hit.subtitleRanges ? { ranges: hit.subtitleRanges } : {})
        };
      }
      return {
        ...(hit.projectName ? { lead: hit.projectName } : {}),
        ...(hit.sessionTitle ? { text: hit.sessionTitle } : {}),
        ...(hit.sessionTitle && hit.sessionTitle === hit.subtitle && hit.subtitleRanges
          ? { ranges: hit.subtitleRanges }
          : {})
      };
  }
}

/** Never the date or the scope: the time label and the scope control say those. */
export function rowDetail(row: PaletteRow, scope: SearchScope): RowDetail | null {
  const hit = rowHit(row);
  if (row.group === "lines") return { text: `${row.path}:${row.line}` };
  const detail: RowDetail =
    row.group === "automations"
      ? row.agent.description
        ? { text: row.agent.description }
        : {}
      : row.group === "settings"
        ? { text: row.setting.place }
        : hit
          ? hitDetail(hit, scope)
          : {};
  return detail.lead || detail.text ? detail : null;
}

const clock = new Intl.DateTimeFormat(formatLocale, { hour: "numeric", minute: "2-digit" });

const sameLocalDay = (a: Date, b: Date): boolean =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

/** Today: the clock time; otherwise the session date label. The archived scope dates a chat by its archiving. */
export function rowTime(
  row: PaletteRow,
  scope: SearchScope,
  now: Date = new Date()
): string | null {
  const hit = rowHit(row);
  if (!hit) return null;
  const at = scope === "archived" ? (hit.archivedAt ?? hit.modifiedAt) : hit.modifiedAt;
  if (!(at > 0)) return null;
  return sameLocalDay(new Date(at), now) ? clock.format(new Date(at)) : sessionDateLabel(at, now);
}

/** What a screen reader reads for the row: title and secondary line. */
export function rowLabel(row: PaletteRow, scope: SearchScope): string {
  const detail = rowDetail(row, scope);
  return [rowTitle(row), detail?.lead, detail?.text]
    .filter((part): part is string => Boolean(part))
    .join(", ");
}
