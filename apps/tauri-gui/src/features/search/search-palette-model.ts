/**
 * ⌘K search palette model (pure). The runtime ranks and caps every group
 * (`searchEverything`, `agent/global-search.ts`); this module reads that
 * answer (hits with their matched ranges, group totals), builds the request,
 * owns the fixed command list and says what opening a hit means. The row list
 * is laid out in `search-palette-rows.ts`. Never re-ranks hits.
 * Swift twin: `GlobalSearchPalette` (Views/ShellModal.swift).
 */

import { shortcutLabel } from "../../application/app-menu-model.js";
import type { DesktopPlatform } from "../../domain/capabilities.js";
import { isRecord } from "../../domain/is-record.js";
import {
  libraryOpenPlan,
  type LibraryEntry,
  type LibraryOpenPlan
} from "../library/library-model.js";
import { uiText } from "../../i18n/ui-text.js";
import { readInventory, type SearchInventory } from "./search-palette-inventory.js";

/** A matched span of a string: UTF-16 code-unit offsets `[start, end)` (the runtime's, equal to JS string indices). */
export type HighlightRange = readonly [number, number];

export interface SearchHit {
  kind: "chat" | "project" | "artifact";
  /** Chat: session id. Project: project id. Artifact: absolute path. */
  id: string;
  title: string;
  subtitle: string;
  modifiedAt: number;
  projectId?: string;
  projectName?: string;
  sessionId?: string;
  /** Chats: the message `subtitle` quotes; the chat opens there. */
  messageId?: string;
  archived?: boolean;
  /** Chat: when it was archived (ms epoch), present with `archived`. */
  archivedAt?: number;
  /** Chat: why the runtime returned it; "semantic" is a related chat, not a literal match. */
  matchType?: SearchMatchType;
  /** Spans of `title` / `subtitle` that matched the query literally. */
  titleRanges?: HighlightRange[];
  subtitleRanges?: HighlightRange[];
  design?: boolean;
  icon?: string;
  chatCount?: number;
  path?: string;
  /** `workspace`: a file of the served code workspace, `path` is relative to it. */
  area?: "session" | "library" | "workspace";
  absolutePath?: string;
  specKind?: "dashboard" | "whiteboard";
  sessionTitle?: string;
}

export type SearchMatchType = "title" | "semantic" | "lexical" | "recent";

export interface SearchResult {
  query: string;
  chats: SearchHit[];
  projects: SearchHit[];
  artifacts: SearchHit[];
  /** How many hits match in all, per requested group (absent from an older runtime). */
  totals?: SearchTotals;
  /** Groups whose total is a lower bound ("50+"). */
  totalsAtLeast?: Array<"chat" | "artifact">;
  /** What exists, so the palette offers only that (absent from an older runtime). */
  inventory?: SearchInventory;
}

export type SearchTotals = Partial<Record<SearchHit["kind"], number>>;

export const EMPTY_SEARCH_RESULT: SearchResult = {
  query: "",
  chats: [],
  projects: [],
  artifacts: []
};

const str = (value: unknown): string | undefined =>
  typeof value === "string" && value.length > 0 ? value : undefined;

/** `[start, end)` pairs, sorted and non-overlapping; anything else reads as no ranges. */
function readRanges(value: unknown): HighlightRange[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const ranges: HighlightRange[] = [];
  let end = 0;
  for (const item of value) {
    if (!Array.isArray(item) || item.length !== 2) return undefined;
    const [from, to] = item as unknown[];
    if (!Number.isInteger(from) || !Number.isInteger(to)) return undefined;
    if ((from as number) < end || (to as number) <= (from as number)) return undefined;
    ranges.push([from as number, to as number]);
    end = to as number;
  }
  return ranges.length > 0 ? ranges : undefined;
}

function readHit(value: unknown, kind: SearchHit["kind"]): SearchHit | null {
  if (!isRecord(value) || value.kind !== kind) return null;
  const id = str(value.id);
  const title = typeof value.title === "string" ? value.title : undefined;
  if (!id || title === undefined) return null;
  const hit: SearchHit = {
    kind,
    id,
    title,
    subtitle: typeof value.subtitle === "string" ? value.subtitle : "",
    modifiedAt: typeof value.modifiedAt === "number" ? value.modifiedAt : 0
  };
  for (const key of [
    "projectId",
    "projectName",
    "sessionId",
    "messageId",
    "icon",
    "path",
    "absolutePath",
    "sessionTitle"
  ] as const) {
    const field = str(value[key]);
    if (field) hit[key] = field;
  }
  if (value.archived === true) hit.archived = true;
  if (typeof value.archivedAt === "number") hit.archivedAt = value.archivedAt;
  if (
    value.matchType === "title" ||
    value.matchType === "semantic" ||
    value.matchType === "lexical" ||
    value.matchType === "recent"
  ) {
    hit.matchType = value.matchType;
  }
  const titleRanges = readRanges(value.titleRanges);
  if (titleRanges) hit.titleRanges = titleRanges;
  const subtitleRanges = readRanges(value.subtitleRanges);
  if (subtitleRanges) hit.subtitleRanges = subtitleRanges;
  if (value.design === true) hit.design = true;
  if (typeof value.chatCount === "number") hit.chatCount = value.chatCount;
  if (value.area === "session" || value.area === "library" || value.area === "workspace") {
    hit.area = value.area;
  }
  if (value.specKind === "dashboard" || value.specKind === "whiteboard") {
    hit.specKind = value.specKind;
  }
  if (kind === "artifact" && (!hit.path || !hit.absolutePath)) return null;
  if (kind === "artifact" && hit.area !== "workspace" && !hit.projectId) return null;
  return hit;
}

function readGroup(value: unknown, kind: SearchHit["kind"]): SearchHit[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => readHit(item, kind) ?? []);
}

function readTotals(value: unknown): SearchTotals | undefined {
  if (!isRecord(value)) return undefined;
  const totals: SearchTotals = {};
  for (const kind of ["chat", "project", "artifact"] as const) {
    const count = value[kind];
    if (typeof count === "number" && Number.isFinite(count) && count >= 0) totals[kind] = count;
  }
  return totals;
}

/** The `searchEverything` answer; malformed hits drop, a non-object is null. */
export function readSearchResult(result: unknown): SearchResult | null {
  if (!isRecord(result)) return null;
  const totals = readTotals(result.totals);
  const atLeast = Array.isArray(result.totalsAtLeast)
    ? result.totalsAtLeast.filter(
        (kind): kind is "chat" | "artifact" => kind === "chat" || kind === "artifact"
      )
    : [];
  const inventory = readInventory(result.inventory);
  return {
    query: typeof result.query === "string" ? result.query : "",
    chats: readGroup(result.chats, "chat"),
    projects: readGroup(result.projects, "project"),
    artifacts: readGroup(result.artifacts, "artifact"),
    ...(totals ? { totals } : {}),
    ...(totals && atLeast.length > 0 ? { totalsAtLeast: atLeast } : {}),
    ...(inventory ? { inventory } : {})
  };
}

/** Which chats the runtime searches: everything, the served workspace's chats, or the archive. */
export type SearchScope = "all" | "workspace" | "archived";

/** The kind tabs: every group, one, or the matching lines inside the project's files. */
export type SearchKind = "all" | SearchHit["kind"] | "lines";

export interface SearchRequest {
  query: string;
  scope: SearchScope;
  kind: SearchKind;
  /** Re-list instead of reusing the runtime's snapshot; the opening request only. */
  fresh?: boolean;
}

/**
 * What a kind tab other than "All" asks for: the runtime's cap (`GLOBAL_SEARCH_MAX_LIMIT`).
 * @provenance contract
 */
const KIND_TAB_LIMIT = 50;

/** The `searchEverything` params of a palette state. */
export function searchParams(request: SearchRequest): Record<string, unknown> {
  return {
    query: request.query,
    scope: request.scope,
    workspaceFiles: true,
    ...(request.kind === "all" ? {} : { kinds: [request.kind], limit: KIND_TAB_LIMIT }),
    ...(request.fresh ? { fresh: true } : {})
  };
}

/** The scopes on offer: the workspace segment needs a served workspace. */
export function availableScopes(hasWorkspace: boolean): SearchScope[] {
  return hasWorkspace ? ["all", "workspace", "archived"] : ["all", "archived"];
}

/** Tab / Shift-Tab: the next scope on offer, wrapping; a scope no longer offered restarts at the first. */
export function cycleScope(
  current: SearchScope,
  available: readonly SearchScope[],
  step: 1 | -1
): SearchScope {
  const at = available.indexOf(current);
  const first = available[0] ?? "all";
  if (at < 0) return first;
  return available[(at + step + available.length) % available.length] ?? first;
}

export const SEARCH_KINDS: readonly SearchKind[] = ["all", "chat", "project", "artifact"];

export type PaletteCommandId =
  | "new-chat"
  | "new-incognito-chat"
  | "new-project"
  | "library"
  | "agents"
  | "skills"
  | "connectors"
  | "archive"
  | "settings"
  | "project-settings"
  | "onboarding";

export interface PaletteCommand {
  id: PaletteCommandId;
  title: string;
  glyph: string;
  /** Words a person may type that the title does not carry (English, like the settings pages' terms). */
  searchTerms?: readonly string[];
}

/** The app commands the palette offers (the sidebar's own actions). */
export const PALETTE_COMMANDS: readonly PaletteCommand[] = [
  { id: "new-chat", title: uiText("nav.search.commands.newChat"), glyph: "plus" },
  {
    id: "new-incognito-chat",
    title: uiText("nav.search.commands.newIncognitoChat"),
    glyph: "ghost"
  },
  { id: "new-project", title: uiText("nav.search.commands.newProject"), glyph: "folder-plus" },
  { id: "library", title: uiText("nav.search.commands.library"), glyph: "books" },
  { id: "agents", title: uiText("agents.page.title"), glyph: "lightning" },
  {
    id: "skills",
    title: uiText("skills.page.title"),
    glyph: "book-open",
    searchTerms: ["skill", "instructions", "scripts"]
  },
  {
    id: "connectors",
    title: uiText("mcp.page.title"),
    glyph: "plug",
    searchTerms: ["mcp", "server", "connection", "integration", "tools"]
  },
  { id: "archive", title: uiText("nav.search.commands.archive"), glyph: "archive" },
  { id: "settings", title: uiText("nav.search.commands.settings"), glyph: "gear" },
  {
    id: "project-settings",
    title: uiText("nav.search.commands.projectSettings"),
    glyph: "sliders-horizontal"
  },
  {
    id: "onboarding",
    title: uiText("nav.search.commands.onboarding"),
    glyph: "sparkle",
    searchTerms: ["onboarding", "setup"]
  }
];

/** The query's whitespace-separated words, lower-cased: the matcher style of every client-side list. */
export function queryWords(query: string): string[] {
  return query.toLocaleLowerCase().split(/\s+/u).filter(Boolean);
}

/**
 * Commands whose title or search terms contain every word of the query (case-insensitive),
 * in catalog order (the incognito chat only in the Chat tab). A fixed list of the client's
 * own actions — the runtime never sees them; no query, no commands.
 */
export function matchingCommands(query: string, incognitoOffered: boolean): PaletteCommand[] {
  const words = queryWords(query);
  if (words.length === 0) return [];
  return PALETTE_COMMANDS.filter((command) => {
    if (command.id === "new-incognito-chat" && !incognitoOffered) return false;
    const searched = [command.title.toLocaleLowerCase(), ...(command.searchTerms ?? [])];
    return words.every((word) => searched.some((text) => text.includes(word)));
  });
}

/** An archived chat row offers Restore. */
export function canRestore(hit: SearchHit): boolean {
  return hit.kind === "chat" && hit.archived === true;
}

/** A live (not archived) chat row offers Archive. */
export function canArchive(hit: SearchHit): boolean {
  return hit.kind === "chat" && hit.archived !== true;
}

/** Mod+Backspace — the platform primary modifier with Backspace. */
export function isArchiveKey(
  event: { key: string; metaKey: boolean; ctrlKey: boolean },
  platform: DesktopPlatform
): boolean {
  return event.key === "Backspace" && (platform === "macos" ? event.metaKey : event.ctrlKey);
}

export function archiveShortcutLabel(platform: DesktopPlatform): string {
  return shortcutLabel({ key: platform === "macos" ? "⌫" : "Backspace", mods: ["mod"] }, platform);
}

/** The Library page's entry for an artifact hit (open plan, Canvas ref). */
export function artifactEntry(hit: SearchHit): LibraryEntry | null {
  if (hit.kind !== "artifact" || !hit.path || !hit.absolutePath || !hit.projectId) return null;
  if (hit.area === "workspace") return null;
  return {
    path: hit.path,
    area: hit.area ?? (hit.path.startsWith("library/") ? "library" : "session"),
    absolutePath: hit.absolutePath,
    size: 0,
    modifiedAt: hit.modifiedAt,
    projectId: hit.projectId,
    ...(hit.sessionId ? { sessionId: hit.sessionId } : {}),
    ...(hit.specKind ? { specKind: hit.specKind } : {}),
    ...(hit.sessionTitle ? { sessionTitle: hit.sessionTitle } : {})
  };
}

export interface PaletteContext {
  /** The chat project the Chat tab serves (null outside it). */
  activeProjectId: string | null;
  displayedSessionId: string | null;
}

export type PaletteOpenPlan =
  /** A chat this runtime already lists: focus it. */
  | { kind: "chat"; sessionId: string }
  /** A chat of another chat project: serve that project with this chat focused. */
  | { kind: "project-chat"; sessionId: string; projectId: string }
  | { kind: "project"; projectId: string }
  /** Artifacts open exactly as on the Library page (`libraryOpenPlan`). */
  | { kind: "artifact"; entry: LibraryEntry; plan: LibraryOpenPlan }
  /** A project file opens in the workspace editor. */
  | { kind: "file"; path: string }
  | { kind: "none" };

export function paletteOpenPlan(hit: SearchHit, context: PaletteContext): PaletteOpenPlan {
  switch (hit.kind) {
    case "chat": {
      const sessionId = hit.sessionId ?? hit.id;
      return !hit.projectId || hit.projectId === context.activeProjectId
        ? { kind: "chat", sessionId }
        : { kind: "project-chat", sessionId, projectId: hit.projectId };
    }
    case "project":
      return { kind: "project", projectId: hit.projectId ?? hit.id };
    case "artifact": {
      if (hit.area === "workspace" && hit.path) return { kind: "file", path: hit.path };
      const entry = artifactEntry(hit);
      if (!entry) return { kind: "none" };
      return { kind: "artifact", entry, plan: libraryOpenPlan(entry, [entry], context) };
    }
  }
}
