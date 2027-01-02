// ── Global search hits ──────────────────────────────────────────────────────
// The snapshot a search reads and the rows it answers with.
import type {
  GlobalSearchHit,
  GlobalSearchProject,
  GlobalSearchDeps
} from "./global-search-types.js";
import type { SessionMeta } from "../sessions/session-list-store.js";
import type { ProjectArtifactsListing, ProjectArtifactEntry } from "../chat/chat-files.js";
import { type GlobalSearchScope, recentChatsInScope } from "./global-search-scope.js";
import { globalMatchRanges, bestScore, WEIGHT } from "./global-search-match.js";
import path from "node:path";

export const SNIPPET_CHARS = 140; // @provenance cap

/** The project index stores seconds (Swift model); everything else is ms. */
function epochMs(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return 0;
  return value < 1e11 ? value * 1000 : value;
}

export function byScoreThenRecency(a: GlobalSearchHit, b: GlobalSearchHit): number {
  return b.score - a.score || b.modifiedAt - a.modifiedAt;
}

export interface SnapshotChat {
  meta: SessionMeta;
  project: GlobalSearchProject | null;
  served: boolean;
}

export interface Snapshot {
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

export function recentChats(
  chats: readonly SnapshotChat[],
  scope: GlobalSearchScope
): GlobalSearchHit[] {
  const order = scope === "archived" ? byArchivedAt : byScoreThenRecency;
  return recentChatsInScope(chats, scope)
    .map((chat) => chatHit(chat, 0, "recent"))
    .sort(order);
}

/** Only the returned recent hits read a transcript. */
export function withPreview(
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

/** Put a transcript passage under a chat, with the message it is from. */
export function quote(hit: GlobalSearchHit, passage: string, messageId: string | undefined): void {
  hit.subtitle = passage.slice(0, SNIPPET_CHARS);
  if (messageId) hit.messageId = messageId;
}

/** Attach the spans of the query in the named fields; an empty span list leaves the field off. */
export function withRanges(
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

export function chatHit(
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

export function projectHit(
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

export function artifactHit(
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
