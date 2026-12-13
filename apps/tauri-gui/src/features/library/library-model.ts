/**
 * Library page model (pure): the runtime's `listProjectArtifacts` answer,
 * category chips, search, the two sections and which chat an entry is
 * addressed through. Kinds come from `domain/artifact-kind.ts` only; the
 * category table is the Mac's (`kind → category`), not a second extension
 * list. Order is the runtime's (newest first) — never re-sorted here.
 */

import { chatDisplayTitle } from "../../application/session-title.js";
import { handedOffField, type HandedOffFrom } from "../../domain/design-handoff-source.js";
import {
  lineageFactsField,
  lineageField,
  type ArtifactLineageFactsView,
  type ArtifactLineageView
} from "../../domain/artifact-lineage.js";
import { isRecord } from "../../domain/is-record.js";
import { libraryOriginText, readLibraryOrigin, type LibraryOrigin } from "./library-origin.js";
import { artifactKindOf, artifactSizeLabel } from "../../domain/artifact-kind.js";
import { sessionDateLabel } from "../sessions/session-date-label.js";
import { canvasRendererFor } from "../../domain/canvas-renderer.js";
import type { ArtifactEntry } from "../../application/artifact-catalog.js";
import { uiText } from "../../i18n/ui-text.js";

export type LibraryScope = "project" | "all";

export interface LibraryEntry {
  /** `artifacts/…` | `skill_output/…` (session area) or `library/<top>/…`. */
  path: string;
  /** `document`: a copy attached before files could be In context (no chat-file ref). */
  area: "session" | "library" | "document";
  absolutePath: string;
  size: number;
  /** ms epoch */
  modifiedAt: number;
  projectId: string;
  /** Session entries: the owning chat; library entries: the chat it was promoted from. */
  sessionId?: string;
  sourceSessionId?: string;
  /** Session entry with a library copy. */
  promoted?: boolean;
  /** A kept file of a chat: the ref it had in that chat (`artifacts/…`). */
  keptFrom?: string;
  /** Where a library file came from; absent when nothing records it. */
  origin?: LibraryOrigin;
  /** The project keeps the file In context: every chat knows it. */
  inContext?: true;
  /** The runtime can open this page in a new design; the client never derives it. */
  canOpenInDesign?: true;
  specKind?: "dashboard" | "whiteboard";
  sessionTitle?: string;
  /** A library entry that is a design's hand-off copy: where it came from. */
  handedOffFrom?: HandedOffFrom;
  /** Where the file was copied from (`lineage` of `listProjectArtifacts`). */
  lineage?: ArtifactLineageView;
  /** Whether the copy's source changed or vanished (`lineageFacts` of `listProjectArtifacts`). */
  lineageFacts?: ArtifactLineageFactsView;
}

export interface LibraryProject {
  id: string;
  name: string;
  libraryRoot: string;
}

export interface LibraryListing {
  scope: LibraryScope;
  projects: LibraryProject[];
  truncated: boolean;
  entries: LibraryEntry[];
}

const str = (value: unknown): string | undefined =>
  typeof value === "string" && value.length > 0 ? value : undefined;

function readEntry(value: unknown): LibraryEntry | null {
  if (!isRecord(value)) return null;
  const { path, absolutePath, projectId } = value;
  if (typeof path !== "string" || path.length === 0) return null;
  if (typeof absolutePath !== "string" || typeof projectId !== "string") return null;
  if (value.area !== "session" && value.area !== "library" && value.area !== "document") {
    return null;
  }
  if (typeof value.size !== "number" || typeof value.modifiedAt !== "number") return null;
  const sessionId = str(value.sessionId);
  const sourceSessionId = str(value.sourceSessionId);
  const sessionTitle = str(value.sessionTitle);
  const keptFrom = str(value.keptFrom);
  const origin = readLibraryOrigin(value.origin);
  return {
    path,
    area: value.area,
    absolutePath,
    size: value.size,
    modifiedAt: value.modifiedAt,
    projectId,
    ...(sessionId ? { sessionId } : {}),
    ...(sourceSessionId ? { sourceSessionId } : {}),
    ...(value.promoted === true ? { promoted: true } : {}),
    ...(keptFrom ? { keptFrom } : {}),
    ...(origin ? { origin } : {}),
    ...(value.inContext === true ? { inContext: true as const } : {}),
    ...(value.canOpenInDesign === true ? { canOpenInDesign: true as const } : {}),
    ...(value.specKind === "dashboard" || value.specKind === "whiteboard"
      ? { specKind: value.specKind }
      : {}),
    ...(sessionTitle ? { sessionTitle } : {}),
    ...(value.area === "library" ? handedOffField(value.handedOffFrom) : {}),
    ...lineageField(value.lineage),
    ...lineageFactsField(value.lineageFacts)
  };
}

/** A `listProjectArtifacts` result; null for a failure or a malformed payload. */
export function readProjectArtifacts(result: unknown): LibraryListing | null {
  if (!isRecord(result) || result.success !== true) return null;
  const projects = (Array.isArray(result.projects) ? result.projects : []).flatMap((value) =>
    isRecord(value) && typeof value.id === "string" && typeof value.name === "string"
      ? [{ id: value.id, name: value.name, libraryRoot: str(value.libraryRoot) ?? "" }]
      : []
  );
  const entries = (Array.isArray(result.entries) ? result.entries : []).flatMap((value) => {
    const entry = readEntry(value);
    return entry ? [entry] : [];
  });
  return {
    scope: result.scope === "all" ? "all" : "project",
    projects,
    truncated: result.truncated === true,
    entries
  };
}

/** The `listProjectArtifacts` error text, or a fallback. */
export function projectArtifactsError(result: unknown): string {
  return isRecord(result) && typeof result.error === "string" && result.error.length > 0
    ? result.error
    : uiText("library.listFailed");
}

export type LibraryCategory =
  | "documents"
  | "presentations"
  | "spreadsheets"
  | "dashboards"
  | "images"
  | "webPages"
  | "other";

/** Chip order and labels (the Mac uses the same). "other" shows only under All. */
export const LIBRARY_CATEGORIES: ReadonlyArray<{
  id: Exclude<LibraryCategory, "other">;
  label: string;
}> = [
  { id: "documents", label: uiText("library.category.documents") },
  { id: "presentations", label: uiText("library.category.presentations") },
  { id: "spreadsheets", label: uiText("library.category.spreadsheets") },
  { id: "dashboards", label: uiText("library.category.dashboards") },
  { id: "images", label: uiText("library.category.images") },
  { id: "webPages", label: uiText("library.category.webPages") }
];

export type LibraryFilter = "all" | Exclude<LibraryCategory, "other">;

export function libraryCategory(entry: Pick<LibraryEntry, "path" | "specKind">): LibraryCategory {
  switch (artifactKindOf(entry.path)) {
    case "html":
      return entry.specKind === "dashboard" ? "dashboards" : "webPages";
    case "image":
      return "images";
    case "presentation":
      return "presentations";
    case "spreadsheet":
      return "spreadsheets";
    case "document":
    case "pdf":
    case "text":
      return "documents";
    default:
      return "other";
  }
}

/** "All" plus one chip per category that has entries, in chip order. */
export function libraryFilters(entries: readonly LibraryEntry[]): LibraryFilter[] {
  const present = new Set(entries.map(libraryCategory));
  return ["all", ...LIBRARY_CATEGORIES.map((c) => c.id).filter((id) => present.has(id))];
}

export function libraryFileName(entry: Pick<LibraryEntry, "path">): string {
  return entry.path.split("/").pop() || entry.path;
}

export type ProjectFilesKind = "all" | "kept" | "inContext" | "fromChats";

/** Lives in the project (`library/…`): kept by a chat, or handed over by a design. */
export const isKeptEntry = (entry: Pick<LibraryEntry, "area">): boolean => entry.area === "library";
/** Still in the chat that made it. */
export const isFromChatEntry = (entry: Pick<LibraryEntry, "area">): boolean =>
  entry.area === "session";
export const isInContextEntry = (entry: Pick<LibraryEntry, "inContext">): boolean =>
  entry.inContext === true;

export function libraryProjectName(
  entry: Pick<LibraryEntry, "projectId">,
  projects: readonly LibraryProject[]
): string | null {
  return projects.find((project) => project.id === entry.projectId)?.name ?? null;
}

/** The chat a file belongs to: the recorded origin, else the chat that still holds it. */
export function libraryOriginOf(entry: LibraryEntry): LibraryOrigin | undefined {
  if (entry.origin) return entry.origin;
  return entry.area === "session" && entry.sessionId
    ? { kind: "chat", sessionId: entry.sessionId }
    : undefined;
}

/** Chat titles of a listing by chat id. */
export function libraryChatTitles(entries: readonly LibraryEntry[]): Map<string, string> {
  const titles = new Map<string, string>();
  for (const entry of entries) {
    if (entry.sessionId && entry.sessionTitle && !titles.has(entry.sessionId)) {
      titles.set(entry.sessionId, entry.sessionTitle);
    }
  }
  return titles;
}

/** The "From" text of a row; null when nothing records the origin. */
export function libraryOriginLine(
  entry: LibraryEntry,
  titles: ReadonlyMap<string, string>
): string | null {
  const origin = libraryOriginOf(entry);
  const title = origin?.kind === "chat" ? chatDisplayTitle(titles.get(origin.sessionId)) : null;
  return libraryOriginText(origin, title);
}

/**
 * The muted line under a file's name: the project (a list of every project), where it came from,
 * when it changed and how big it is — whatever is known, joined by a middle dot.
 */
export function libraryMetaLine(
  entry: LibraryEntry,
  titles: ReadonlyMap<string, string>,
  projectName: string | null
): string {
  return [
    projectName,
    libraryOriginLine(entry, titles),
    entry.modifiedAt > 0 ? sessionDateLabel(entry.modifiedAt) : null,
    artifactSizeLabel(entry.size)
  ]
    .filter((part): part is string => part !== null && part !== "")
    .join(" · ");
}

/** Counts behind the kind chips. */
export function projectFilesCounts(
  entries: readonly LibraryEntry[]
): Record<ProjectFilesKind, number> {
  return {
    all: entries.length,
    kept: entries.filter(isKeptEntry).length,
    inContext: entries.filter(isInContextEntry).length,
    fromChats: entries.filter(isFromChatEntry).length
  };
}

const KIND_TEST: Record<ProjectFilesKind, (entry: LibraryEntry) => boolean> = {
  all: () => true,
  kept: isKeptEntry,
  inContext: isInContextEntry,
  fromChats: isFromChatEntry
};

/**
 * Kind and category chips plus a case-insensitive search over file name, chat title and project
 * name. Runtime order is kept (newest first).
 */
export function filterLibrary(
  entries: readonly LibraryEntry[],
  filter: LibraryFilter,
  query: string,
  projects: readonly LibraryProject[] = [],
  kind: ProjectFilesKind = "all"
): LibraryEntry[] {
  const needle = query.trim().toLocaleLowerCase();
  return entries.filter((entry) => {
    if (!KIND_TEST[kind](entry)) return false;
    if (filter !== "all" && libraryCategory(entry) !== filter) return false;
    if (needle.length === 0) return true;
    return [libraryFileName(entry), entry.sessionTitle, libraryProjectName(entry, projects)].some(
      (field) => field?.toLocaleLowerCase().includes(needle) === true
    );
  });
}

export interface LibraryGroup {
  /** Null: files that belong to no chat. */
  sessionId: string | null;
  title: string;
  entries: LibraryEntry[];
}

/**
 * The list grouped by the chat each file belongs to (kept and not kept alike), the rest under "Not
 * from a chat". Groups run newest first by their newest file; a tie keeps the order of first
 * appearance; inside a group the list's own order stays.
 */
export function groupLibraryByChat(
  entries: readonly LibraryEntry[],
  titles: ReadonlyMap<string, string>
): LibraryGroup[] {
  const groups = new Map<string | null, LibraryEntry[]>();
  for (const entry of entries) {
    const origin = libraryOriginOf(entry);
    const key = origin?.kind === "chat" ? origin.sessionId : null;
    groups.set(key, [...(groups.get(key) ?? []), entry]);
  }
  const newest = (list: readonly LibraryEntry[]): number =>
    list.reduce((latest, entry) => Math.max(latest, entry.modifiedAt), 0);
  return [...groups.entries()]
    .map(([sessionId, list], index) => ({
      sessionId,
      list,
      index,
      title:
        sessionId === null ? uiText("library.notFromChat") : chatDisplayTitle(titles.get(sessionId))
    }))
    .sort((a, b) => newest(b.list) - newest(a.list) || a.index - b.index)
    .map(({ sessionId, title, list }) => ({ sessionId, title, entries: list }));
}

/** Stable identity: refs repeat across chats and projects. */
export function libraryEntryKey(entry: LibraryEntry): string {
  return `${entry.projectId}:${entry.area}:${entry.area === "session" ? (entry.sessionId ?? "") : ""}:${entry.path}`;
}

/** `library/<top>`: what "Remove from library" removes, and `<top>` for the confirmation. */
export function libraryTop(path: string): { top: string; ref: string } | null {
  const [root, top] = path.split("/");
  return root === "library" && top ? { top, ref: `library/${top}` } : null;
}

/** Session deliverables can be promoted (or their library copy updated). */
export function canPromoteLibraryEntry(entry: LibraryEntry): boolean {
  return (
    entry.area === "session" &&
    entry.sessionId !== undefined &&
    (entry.path.startsWith("artifacts/") || entry.path.startsWith("skill_output/"))
  );
}

/** The displayed chat and the project it belongs to (the project the chat serves). */
export interface LibraryContext {
  displayedSessionId: string | null;
  activeProjectId: string | null;
}

/**
 * The chat an entry is addressed through (thumbnails, Canvas, library
 * removal): its own chat, else any listed chat of the same project, else the
 * displayed chat when it belongs to that project; null when none is known.
 */
export function chatForEntry(
  entry: LibraryEntry,
  entries: readonly LibraryEntry[],
  context: LibraryContext
): string | null {
  if (entry.sessionId) return entry.sessionId;
  const listed = entries.find(
    (other) => other.projectId === entry.projectId && other.area === "session" && other.sessionId
  )?.sessionId;
  if (listed) return listed;
  return entry.projectId === context.activeProjectId ? context.displayedSessionId : null;
}

export type LibraryOpenPlan =
  /** The Canvas beside the displayed chat (its ref resolves there). */
  | { kind: "canvas" }
  /** Another chat's Canvas: go to that chat (maybe another project), then open it. */
  | { kind: "chat"; sessionId: string; projectId: string }
  /** No renderer, or no chat to address it through: the system opener. */
  | { kind: "system" };

export function libraryOpenPlan(
  entry: LibraryEntry,
  entries: readonly LibraryEntry[],
  context: LibraryContext
): LibraryOpenPlan {
  if (entry.area === "document" || canvasRendererFor(entry.path) === null) {
    return { kind: "system" };
  }
  const sameProject = entry.projectId === context.activeProjectId;
  if (
    sameProject &&
    context.displayedSessionId !== null &&
    (entry.area === "library" || entry.sessionId === context.displayedSessionId)
  ) {
    return { kind: "canvas" };
  }
  const sessionId = chatForEntry(entry, entries, context);
  return sessionId ? { kind: "chat", sessionId, projectId: entry.projectId } : { kind: "system" };
}

/** The inspector tile's entry shape (`ArtifactTile`). */
export function libraryTileEntry(entry: LibraryEntry): ArtifactEntry {
  return {
    path: entry.path,
    displayName: libraryFileName(entry),
    size: entry.size,
    modifiedAt: entry.modifiedAt,
    origin: "generated",
    source: entry.sessionTitle ?? "",
    absolutePath: entry.absolutePath,
    ...(entry.promoted ? { promoted: true } : {}),
    ...(entry.canOpenInDesign ? { canOpenInDesign: true as const } : {}),
    ...(entry.handedOffFrom ? { handedOffFrom: entry.handedOffFrom } : {}),
    ...(entry.lineage ? { lineage: entry.lineage } : {}),
    ...(entry.lineageFacts ? { lineageFacts: entry.lineageFacts } : {})
  };
}
