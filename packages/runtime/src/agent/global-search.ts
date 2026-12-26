/**
 * Global search — the ⌘K palette of every client: one query over chats, chat
 * projects and artifacts. Composes the existing owners and adds no index of
 * its own:
 *
 * - Chats: `SessionSearchService` (hybrid semantic + lexical over transcripts)
 *   over every chat project's saved chats plus the chats of the code workspace
 *   the runtime serves; a title match ranks above a transcript match.
 * - Projects: the chat project catalog (name, then summary).
 * - Artifacts: `listProjectArtifacts` over every project (file name, ref,
 *   the chat that made it, the project).
 *
 * `scope` narrows the chats (all / the served workspace / the archive) and
 * `kinds` picks the groups; a group that is not requested is empty and costs
 * no transcript search. Every answer also carries the query-independent
 * `inventory` (`searchInventory`), which needs the artifact listing once per
 * snapshot, requested or not. Projects match only in the
 * `all` scope; the `workspace` scope's artifacts are the served chat project's.
 *
 * Projects and artifacts match lexically through `foldForMatch` (any script,
 * case- and Latin-accent-insensitive; multi-word queries match word by word
 * via ICU segmentation). An empty query returns the recent items of each group.
 *
 * Cost: the listings (session metadata, project catalog, artifact walk) are a
 * snapshot taken on the first query and reused until a request asks for a
 * `fresh` one — the palette asks once when it opens, so keystrokes never
 * re-walk every chat folder. Transcript text and vectors are cached inside
 * `SessionSearchService` per chat and message count.
 */

import path from "node:path";

import {
  listProjectArtifacts,
  type ProjectArtifactEntry,
  type ProjectArtifactsListing
} from "../chat/chat-files.js";
import type { SessionMeta } from "../sessions/session-list-store.js";
import type {
  GlobalSearchDeps,
  GlobalSearchHit,
  GlobalSearchParams,
  GlobalSearchProject,
  GlobalSearchResult
} from "./global-search-types.js";
import { bestScore, globalMatchRanges, globalMatchScore, WEIGHT } from "./global-search-match.js";
import {
  chatsInScope,
  GLOBAL_SEARCH_KINDS,
  readGlobalSearchKinds,
  readGlobalSearchScope,
  recentChatsInScope,
  searchInventory,
  type GlobalSearchKind,
  type GlobalSearchScope
} from "./global-search-scope.js";
import { canonicalizeSessionWorkspace } from "../tools/workspace-write/session-workspace-scope.js";

export { globalMatchScore };
export type {
  GlobalSearchDeps,
  GlobalSearchHit,
  GlobalSearchParams,
  GlobalSearchProject,
  GlobalSearchResult
};
export type { GlobalSearchKind, GlobalSearchScope };

export const GLOBAL_SEARCH_DEFAULT_LIMIT = 8; // @provenance design: hits per group when the client names no limit
export const GLOBAL_SEARCH_MAX_LIMIT = 50; // @provenance cap
const SNIPPET_CHARS = 140; // @provenance cap

/** Lenient IPC params (`searchEverything`): unknown fields drop, a non-string query is empty. */
export function readGlobalSearchParams(raw: unknown): GlobalSearchParams {
  const record = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const scope = readGlobalSearchScope(record.scope);
  const kinds = readGlobalSearchKinds(record.kinds);
  return {
    query: typeof record.query === "string" ? record.query : "",
    ...(typeof record.limit === "number" ? { limit: record.limit } : {}),
    ...(record.fresh === true ? { fresh: true } : {}),
    ...(scope !== "all" ? { scope } : {}),
    ...(kinds.length > 0 ? { kinds } : {})
  };
}

/** A runtime without the search wired answers with empty groups. */
export function emptyGlobalSearch(params: GlobalSearchParams): GlobalSearchResult {
  return { query: params.query?.trim() ?? "", chats: [], projects: [], artifacts: [] };
}

/** The project index stores seconds (Swift model); everything else is ms. */
function epochMs(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return 0;
  return value < 1e11 ? value * 1000 : value;
}

function byScoreThenRecency(a: GlobalSearchHit, b: GlobalSearchHit): number {
  return b.score - a.score || b.modifiedAt - a.modifiedAt;
}

function clampLimit(limit: number | undefined): number {
  if (typeof limit !== "number" || !Number.isFinite(limit)) return GLOBAL_SEARCH_DEFAULT_LIMIT;
  return Math.max(1, Math.min(GLOBAL_SEARCH_MAX_LIMIT, Math.floor(limit)));
}

interface SnapshotChat {
  meta: SessionMeta;
  project: GlobalSearchProject | null;
  served: boolean;
}

interface Snapshot {
  projects: GlobalSearchProject[];
  projectsById: Map<string, GlobalSearchProject>;
  chats: SnapshotChat[];
  chatsById: Map<string, SnapshotChat>;
  /** The chat project whose root is the served workspace. */
  servedProject: GlobalSearchProject | null;
  hasServedWorkspace: boolean;
  /** Listed on first use, per walked project set (`""` = every project). */
  artifacts: Map<string, ProjectArtifactsListing>;
}

export class GlobalSearchService {
  private snapshot: Snapshot | null = null;

  constructor(private readonly deps: GlobalSearchDeps) {}

  async search(params: GlobalSearchParams = {}): Promise<GlobalSearchResult> {
    const query = typeof params.query === "string" ? params.query.trim() : "";
    const limit = clampLimit(params.limit);
    if (params.fresh === true || !this.snapshot) this.snapshot = this.takeSnapshot();
    const snapshot = this.snapshot;
    const scope = readGlobalSearchScope(params.scope);
    const kinds = new Set(params.kinds?.length ? params.kinds : GLOBAL_SEARCH_KINDS);
    const result: GlobalSearchResult = { query, chats: [], projects: [], artifacts: [] };
    const totals: NonNullable<GlobalSearchResult["totals"]> = {};
    const atLeast: Array<"chat" | "artifact"> = [];
    if (kinds.has("chat")) {
      const chats = chatsInScope(snapshot.chats, scope);
      if (query) {
        const matched = await this.matchChats(snapshot, chats, query);
        totals.chat = matched.length;
        if (matched.length >= GLOBAL_SEARCH_MAX_LIMIT) atLeast.push("chat");
        result.chats = matched.slice(0, limit);
      } else {
        const recent = recentChats(chats, scope);
        totals.chat = recent.length;
        result.chats = recent.slice(0, limit).map((hit) => withPreview(hit, snapshot, this.deps));
      }
    }
    if (kinds.has("project") && scope === "all") {
      const matched = snapshot.projects
        .map((project) => projectHit(project, snapshot, query))
        .filter((hit) => !query || hit.score > 0)
        .sort(byScoreThenRecency);
      totals.project = matched.length;
      result.projects = matched.slice(0, limit);
    } else if (kinds.has("project")) totals.project = 0;
    const walked = this.artifactScope(snapshot, scope);
    // The palette opens a hit by its chat-file ref; an attached copy (`area: "document"`) has none.
    const listed = walked
      ? this.artifactsOf(snapshot, walked).entries.filter(
          (entry): entry is ProjectArtifactEntry & { area: "session" | "library" } =>
            entry.area !== "document"
        )
      : [];
    if (walked && kinds.has("artifact")) {
      const listing = this.artifactsOf(snapshot, walked);
      const matched = listed
        .map((entry) => artifactHit(entry, snapshot, query))
        .filter((hit) => !query || hit.score > 0)
        .sort(byScoreThenRecency);
      totals.artifact = matched.length;
      result.artifacts = matched.slice(0, limit);
      if (listing.truncated) {
        result.artifactsTruncated = true;
        atLeast.push("artifact");
      }
    } else if (kinds.has("artifact")) totals.artifact = 0;
    result.totals = totals;
    result.inventory = searchInventory(
      {
        chats: snapshot.chats,
        projects: snapshot.projects,
        servedProjectId: snapshot.servedProject?.id ?? null,
        hasServedWorkspace: snapshot.hasServedWorkspace,
        hasArtifacts: listed.length > 0
      },
      scope
    );
    if (atLeast.length > 0) result.totalsAtLeast = atLeast;
    return result;
  }

  /** The projects whose artifacts the scope may list; null: none. */
  private artifactScope(
    snapshot: Snapshot,
    scope: GlobalSearchScope
  ): GlobalSearchProject[] | null {
    if (scope === "archived") return null;
    if (scope === "workspace") return snapshot.servedProject ? [snapshot.servedProject] : null;
    return snapshot.projects;
  }

  private takeSnapshot(): Snapshot {
    const canonical = this.deps.canonicalRoot ?? canonicalizeSessionWorkspace;
    const projects = this.deps.listProjects();
    const byRoot = new Map<string, GlobalSearchProject>();
    for (const project of projects) byRoot.set(canonical(project.workspaceRoot), project);
    const servedRoot = this.deps.servedWorkspaceRoot?.() ?? null;
    const served = servedRoot ? canonical(servedRoot) : null;
    let servedProject: GlobalSearchProject | null = null;
    const rootKeys = new Map<string, string>();
    const chats: SnapshotChat[] = [];
    for (const meta of this.deps.listSessions()) {
      if ((meta.messageCount ?? 0) <= 0 || !meta.workspaceRoot) continue;
      let key = rootKeys.get(meta.workspaceRoot);
      if (key === undefined) {
        key = canonical(meta.workspaceRoot);
        rootKeys.set(meta.workspaceRoot, key);
      }
      const project = byRoot.get(key) ?? null;
      if (project || key === served) chats.push({ meta, project, served: key === served });
    }
    if (served) servedProject = byRoot.get(served) ?? null;
    return {
      projects,
      projectsById: new Map(projects.map((project) => [project.id, project])),
      chats,
      chatsById: new Map(chats.map((chat) => [chat.meta.id, chat])),
      servedProject,
      hasServedWorkspace: served !== null,
      artifacts: new Map()
    };
  }

  private artifactsOf(
    snapshot: Snapshot,
    projects: readonly GlobalSearchProject[]
  ): ProjectArtifactsListing {
    const key =
      projects === snapshot.projects ? "" : projects.map((project) => project.id).join("\n");
    let listing = snapshot.artifacts.get(key);
    if (!listing) {
      const list = this.deps.listArtifacts ?? listProjectArtifacts;
      listing = list(
        projects.map((project) => ({ projectId: project.id, projectRoot: project.workspaceRoot }))
      );
      snapshot.artifacts.set(key, listing);
    }
    return listing;
  }

  /** Transcript hits (hybrid) merged with title hits; a title match outranks a passage. */
  private async matchChats(
    snapshot: Snapshot,
    scoped: readonly SnapshotChat[],
    query: string
  ): Promise<GlobalSearchHit[]> {
    const hits = new Map<string, GlobalSearchHit>();
    for (const chat of scoped) {
      const score = globalMatchScore(query, chat.meta.title);
      if (score > 0) {
        hits.set(chat.meta.id, withRanges(chatHit(chat, score, "title"), query, { title: true }));
      }
    }
    const scopedIds = new Set(scoped.map((chat) => chat.meta.id));
    const transcript = await this.deps.searchSessions(
      query,
      GLOBAL_SEARCH_MAX_LIMIT,
      scoped.map((chat) => ({
        id: chat.meta.id,
        ...(chat.meta.title !== undefined ? { title: chat.meta.title } : {}),
        messageCount: chat.meta.messageCount
      }))
    );
    for (const found of transcript) {
      const chat = snapshot.chatsById.get(found.sessionId);
      if (!chat || !scopedIds.has(chat.meta.id)) continue;
      const existing = hits.get(found.sessionId);
      const passage = found.snippet && found.snippet !== chat.meta.title ? found.snippet : "";
      const literal = found.matchType === "lexical";
      if (existing) {
        if (!existing.subtitle && passage) {
          existing.subtitle = passage.slice(0, SNIPPET_CHARS);
          if (literal) withRanges(existing, query, { subtitle: true });
        }
        continue;
      }
      const hit = chatHit(chat, found.score, found.matchType);
      if (passage) hit.subtitle = passage.slice(0, SNIPPET_CHARS);
      hits.set(
        found.sessionId,
        literal ? withRanges(hit, query, { title: true, subtitle: true }) : hit
      );
    }
    return [...hits.values()].sort(byScoreThenRecency);
  }
}

function recentChats(chats: readonly SnapshotChat[], scope: GlobalSearchScope): GlobalSearchHit[] {
  const order = scope === "archived" ? byArchivedAt : byScoreThenRecency;
  return recentChatsInScope(chats, scope)
    .map((chat) => chatHit(chat, 0, "recent"))
    .sort(order);
}

/** Only the returned recent hits read a transcript. */
function withPreview(
  hit: GlobalSearchHit,
  snapshot: Snapshot,
  deps: GlobalSearchDeps
): GlobalSearchHit {
  const chat = snapshot.chatsById.get(hit.id);
  if (!chat || !deps.previewChat) return hit;
  const title = chat.meta.title;
  hit.subtitle = deps.previewChat({
    id: chat.meta.id,
    ...(title !== undefined ? { title } : {}),
    messageCount: chat.meta.messageCount
  });
  return hit;
}

/** Attach the spans of the query in the named fields; an empty span list leaves the field off. */
function withRanges(
  hit: GlobalSearchHit,
  query: string,
  fields: { title?: boolean; subtitle?: boolean }
): GlobalSearchHit {
  if (fields.title) {
    const ranges = globalMatchRanges(query, hit.title);
    if (ranges.length > 0) hit.titleRanges = ranges;
  }
  if (fields.subtitle) {
    const ranges = globalMatchRanges(query, hit.subtitle);
    if (ranges.length > 0) hit.subtitleRanges = ranges;
  }
  return hit;
}

function byArchivedAt(a: GlobalSearchHit, b: GlobalSearchHit): number {
  return (b.archivedAt ?? 0) - (a.archivedAt ?? 0) || b.modifiedAt - a.modifiedAt;
}

function chatHit(
  chat: SnapshotChat,
  score: number,
  matchType: NonNullable<GlobalSearchHit["matchType"]>
): GlobalSearchHit {
  const { meta, project } = chat;
  const hit: GlobalSearchHit = {
    kind: "chat",
    id: meta.id,
    title: meta.title?.trim() || "Untitled",
    subtitle: "",
    score,
    modifiedAt: epochMs(meta.updatedAt),
    sessionId: meta.id,
    matchType
  };
  if (project) {
    hit.projectId = project.id;
    hit.projectName = project.name;
    if (project.design) hit.design = true;
  } else if (meta.workspaceRoot) {
    hit.projectName = path.basename(meta.workspaceRoot);
  }
  if (meta.archivedAt !== undefined) {
    hit.archived = true;
    hit.archivedAt = epochMs(meta.archivedAt);
  }
  return hit;
}

function projectHit(
  project: GlobalSearchProject,
  snapshot: Snapshot,
  query: string
): GlobalSearchHit {
  const chats = snapshot.chats.filter((chat) => chat.project?.id === project.id);
  const lastChat = chats.reduce(
    (latest, chat) => Math.max(latest, epochMs(chat.meta.updatedAt)),
    0
  );
  const hit: GlobalSearchHit = {
    kind: "project",
    id: project.id,
    title: project.name,
    subtitle: project.summary?.trim() ?? "",
    score: query
      ? bestScore(query, [
          [project.name, WEIGHT.name],
          [project.summary, WEIGHT.summary]
        ])
      : 0,
    modifiedAt: Math.max(epochMs(project.lastViewedAt), epochMs(project.updatedAt), lastChat),
    projectId: project.id,
    projectName: project.name,
    chatCount: chats.length
  };
  if (project.icon) hit.icon = project.icon;
  if (project.color) hit.color = project.color;
  if (project.pinned) hit.pinned = true;
  if (project.isSharedChatSpace) hit.isSharedChatSpace = true;
  if (project.design) hit.design = true;
  return query ? withRanges(hit, query, { title: true, subtitle: true }) : hit;
}

function artifactHit(
  entry: ProjectArtifactEntry & { area: "session" | "library" },
  snapshot: Snapshot,
  query: string
): GlobalSearchHit {
  const project = snapshot.projectsById.get(entry.projectId);
  const sessionTitle = entry.sessionId
    ? snapshot.chatsById.get(entry.sessionId)?.meta.title?.trim() || undefined
    : undefined;
  const fileName = path.basename(entry.path);
  const hit: GlobalSearchHit = {
    kind: "artifact",
    id: entry.absolutePath,
    title: fileName,
    subtitle: sessionTitle ?? project?.name ?? "",
    score: query
      ? bestScore(query, [
          [fileName, WEIGHT.name],
          [entry.path, WEIGHT.path],
          [sessionTitle, WEIGHT.chatTitle],
          [project?.name, WEIGHT.projectName]
        ])
      : 0,
    modifiedAt: entry.modifiedAt,
    projectId: entry.projectId,
    path: entry.path,
    area: entry.area,
    absolutePath: entry.absolutePath
  };
  if (project) hit.projectName = project.name;
  if (project?.design) hit.design = true;
  if (entry.sessionId) hit.sessionId = entry.sessionId;
  if (sessionTitle) hit.sessionTitle = sessionTitle;
  if (entry.specKind) hit.specKind = entry.specKind;
  return query ? withRanges(hit, query, { title: true, subtitle: true }) : hit;
}
