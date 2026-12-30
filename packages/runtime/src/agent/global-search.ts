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

import {
  listProjectArtifacts,
  type ProjectArtifactEntry,
  type ProjectArtifactsListing
} from "../chat/chat-files.js";
import type {
  GlobalSearchDeps,
  GlobalSearchHit,
  GlobalSearchParams,
  GlobalSearchProject,
  GlobalSearchResult,
  WorkspaceFileList
} from "./global-search-types.js";
import { globalMatchScore } from "./global-search-match.js";
import {
  chatsInScope,
  GLOBAL_SEARCH_KINDS,
  readGlobalSearchKinds,
  readGlobalSearchScope,
  searchInventory,
  type GlobalSearchKind,
  type GlobalSearchScope
} from "./global-search-scope.js";
import { canonicalizeSessionWorkspace } from "../tools/workspace-write/session-workspace-scope.js";
import {
  SNIPPET_CHARS,
  byScoreThenRecency,
  type SnapshotChat,
  type Snapshot,
  recentChats,
  withPreview,
  withRanges,
  chatHit,
  projectHit,
  artifactHit
} from "./global-search-hits.js";
import { workspaceFileHits } from "./global-search-files.js";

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
    ...(kinds.length > 0 ? { kinds } : {}),
    ...(record.workspaceFiles === true ? { workspaceFiles: true } : {})
  };
}

/** A runtime without the search wired answers with empty groups. */
export function emptyGlobalSearch(params: GlobalSearchParams): GlobalSearchResult {
  return { query: params.query?.trim() ?? "", chats: [], projects: [], artifacts: [] };
}

function clampLimit(limit: number | undefined): number {
  if (typeof limit !== "number" || !Number.isFinite(limit)) return GLOBAL_SEARCH_DEFAULT_LIMIT;
  return Math.max(1, Math.min(GLOBAL_SEARCH_MAX_LIMIT, Math.floor(limit)));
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
    const files = await this.workspaceFiles(params, scope);
    if (kinds.has("artifact")) {
      const delivered = listed
        .map((entry) => artifactHit(entry, snapshot, query))
        .filter((hit) => !query || hit.score > 0);
      // Without a query the project's files fill the files tab alone: beside the recent chats they say nothing.
      const own =
        files && (query || kinds.size === 1)
          ? workspaceFileHits(files, query, { limit, namesProject: scope !== "workspace" })
          : { hits: [], total: 0 };
      totals.artifact = delivered.length + own.total;
      result.artifacts = [...delivered, ...own.hits].sort(byScoreThenRecency).slice(0, limit);
      if ((walked && this.artifactsOf(snapshot, walked).truncated) || files?.truncated) {
        result.artifactsTruncated = true;
        atLeast.push("artifact");
      }
    }
    result.totals = totals;
    result.inventory = searchInventory(
      {
        chats: snapshot.chats,
        projects: snapshot.projects,
        servedProjectId: snapshot.servedProject?.id ?? null,
        hasServedWorkspace: snapshot.hasServedWorkspace,
        hasArtifacts: listed.length > 0 || (files?.files.length ?? 0) > 0
      },
      scope
    );
    if (atLeast.length > 0) result.totalsAtLeast = atLeast;
    return result;
  }

  private async workspaceFiles(
    params: GlobalSearchParams,
    scope: GlobalSearchScope
  ): Promise<WorkspaceFileList | null> {
    if (params.workspaceFiles !== true || scope === "archived") return null;
    return (await this.deps.listWorkspaceFiles?.()) ?? null;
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
