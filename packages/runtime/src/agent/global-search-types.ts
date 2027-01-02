/** Wire types of the global search (`searchEverything`). */

import type { ProjectArtifactsListing, ProjectArtifactsSource } from "../chat/chat-files.js";
import type { MatchRange } from "./global-search-match.js";
import type {
  GlobalSearchInventory,
  GlobalSearchKind,
  GlobalSearchScope
} from "./global-search-scope.js";
import type { SessionMeta } from "../sessions/session-list-store.js";
import type { SessionLike, SessionSearchHit } from "../sessions/session-search.js";

export interface GlobalSearchHit {
  kind: GlobalSearchKind;
  /** Chat: session id. Project: project id. Artifact: absolute path. */
  id: string;
  title: string;
  /** Secondary line: the matching transcript passage, the project summary, the chat that made a file. */
  subtitle: string;
  /** 0–1; groups are sorted by it, then by recency. Empty query: 0. */
  score: number;
  /** ms epoch of the last change (chat activity, project use, file write). */
  modifiedAt: number;
  /** Chat project the hit belongs to; absent for chats of the code workspace this runtime serves. */
  projectId?: string;
  projectName?: string;
  /** Chat hits: the chat. Artifact hits: the chat that made it (or promoted it). */
  sessionId?: string;
  /** Chats: how they matched (`recent` = empty query). */
  matchType?: "title" | "semantic" | "lexical" | "recent";
  /** Chats: the message `subtitle` quotes; a client opens the chat there. */
  messageId?: string;
  /** Archived chats are found by a query; only the `archived` scope lists them without one. */
  archived?: true;
  /** Archived chats: ms epoch of the archiving. */
  archivedAt?: number;
  /** A Design tab project (or a chat / file of one). */
  design?: true;
  /** Projects. */
  icon?: string;
  color?: string;
  pinned?: true;
  isSharedChatSpace?: true;
  chatCount?: number;
  /** Artifacts: the `listProjectArtifacts` entry fields clients open it with. */
  path?: string;
  /** `workspace`: a file of the served code workspace, `path` is relative to it (only with `workspaceFiles`). */
  area?: "session" | "library" | "workspace";
  absolutePath?: string;
  specKind?: "dashboard" | "whiteboard";
  sessionTitle?: string;
  /** Spans of `title` the query matched (UTF-16 `[start, end)`); only literal matches, never semantic or recent hits. */
  titleRanges?: MatchRange[];
  /** The same for `subtitle`; never for a semantic passage. */
  subtitleRanges?: MatchRange[];
}

export interface GlobalSearchResult {
  query: string;
  chats: GlobalSearchHit[];
  projects: GlobalSearchHit[];
  artifacts: GlobalSearchHit[];
  /** The artifact walk stopped at its cap; only the newest files were searched. */
  artifactsTruncated?: true;
  /** Hits in all per requested group, not only the returned ones. */
  totals?: Partial<Record<GlobalSearchKind, number>>;
  /** Groups whose total is a lower bound: chats under a query stop at the maximum limit, artifacts when the walk was cut. */
  totalsAtLeast?: Array<"chat" | "artifact">;
  /** What exists (scopes and kinds worth offering); constant while the query changes, absent from a runtime without the search. */
  inventory?: GlobalSearchInventory;
}

export interface GlobalSearchProject {
  id: string;
  name: string;
  workspaceRoot: string;
  summary?: string;
  /** Seconds (the Swift index model) or ms epoch. */
  updatedAt?: number;
  /** ms epoch. */
  lastViewedAt?: number;
  icon?: string;
  color?: string;
  pinned?: boolean;
  isSharedChatSpace?: boolean;
  design?: unknown;
}

/** The files of the served code workspace, relative to `root`; the same array until one comes or goes. */
export interface WorkspaceFileList {
  root: string;
  files: readonly string[];
  /** The list stopped at its cap. */
  truncated: boolean;
}

export interface GlobalSearchDeps {
  listProjects: () => GlobalSearchProject[];
  /** Every saved chat (metadata only). */
  listSessions: () => SessionMeta[];
  /** Hybrid transcript search over `sessions` (`SessionSearchService.search`). */
  searchSessions: (
    query: string,
    limit: number,
    sessions: readonly SessionLike[]
  ) => Promise<SessionSearchHit[]>;
  /** One-line preview of a chat's last message (`SessionSearchService.previewOf`); without it recent chats carry no subtitle. */
  previewChat?: (session: SessionLike) => string;
  /** The code workspace this runtime serves: its chats are searched too. null: chat projects only. */
  servedWorkspaceRoot?: () => string | null;
  /** The files of that workspace; without it only delivered files are searched. */
  listWorkspaceFiles?: () => Promise<WorkspaceFileList | null>;
  /** Test seam — production lists the project artifacts folder. */
  listArtifacts?: (sources: readonly ProjectArtifactsSource[]) => ProjectArtifactsListing;
  /** Test seam — production uses the realpath. Comparison key for workspace roots (default: realpath, as the session store scopes). */
  canonicalRoot?: (root: string) => string;
}

export interface GlobalSearchParams {
  query?: string;
  /** Hits per group (default `GLOBAL_SEARCH_DEFAULT_LIMIT`, at most `GLOBAL_SEARCH_MAX_LIMIT`). */
  limit?: number;
  /** Re-list chats, projects and artifacts before searching (the palette sends it when it opens). */
  fresh?: boolean;
  /** Which chats are searched (default `all`). */
  scope?: GlobalSearchScope;
  /** Which groups are searched (default: all three); a group not listed comes back empty. */
  kinds?: GlobalSearchKind[];
  /** Also search the served code workspace's files, for a client that opens them in its editor. */
  workspaceFiles?: boolean;
}
