/**
 * Chat Overview projections — Swift `ChatOverviewPanel` / `ChatOverviewSources`:
 * the file groups (Created · Skill output · Uploaded) and the project library
 * over the one artifact catalog, the sources the transcript cited (deduped by URL, newest first),
 * and the stable per-domain avatar hue. Pure.
 */

import { type ArtifactCategory, type ArtifactEntry } from "../../application/artifact-catalog.js";
import { artifactCategory } from "../../application/artifact-scopes.js";
import { uiText } from "../../i18n/ui-text.js";
import { artifactKindLabel, artifactKindOf } from "../../domain/artifact-kind.js";
import { readChatMessage, type ChatMessage } from "../../domain/presentation.js";
import type { TodoItemView } from "../../domain/todo.js";
import { citationOpenTarget, type CitationOpenTarget } from "../../ui/markdown/safe-link-policy.js";
import { citationHostLabel } from "../chat/inline-citations.js";

/** More files than this show the filter field (Swift `searchThreshold`). */
export const OVERVIEW_FILTER_THRESHOLD = 8;
/** Sources shown before "Show all N" (Swift `collapsedSourceCount`). */
export const OVERVIEW_COLLAPSED_SOURCES = 6;

const FILE_GROUPS: ReadonlyArray<Exclude<ArtifactCategory, "library">> = [
  "created",
  "skills",
  "uploaded"
];

export interface OverviewFileGroup {
  id: Exclude<ArtifactCategory, "library">;
  title: string;
  files: ArtifactEntry[];
}

function matchesQuery(query: string): (entry: ArtifactEntry) => boolean {
  const needle = query.trim().toLowerCase();
  return (entry) =>
    needle.length === 0 ||
    entry.displayName.toLowerCase().includes(needle) ||
    artifactKindLabel(artifactKindOf(entry.path)).toLowerCase().includes(needle);
}

/**
 * This chat's non-empty groups in Swift order; `query` matches the name or
 * the kind label. The project library is its own section (`overviewLibraryFiles`).
 */
export function overviewFileGroups(
  artifacts: ReadonlyArray<ArtifactEntry>,
  query = ""
): OverviewFileGroup[] {
  const matches = matchesQuery(query);
  return FILE_GROUPS.map((id) => ({
    id,
    title: uiText(`inspector.category.${id}`),
    files: artifacts.filter((entry) => artifactCategory(entry) === id && matches(entry))
  })).filter((group) => group.files.length > 0);
}

/** Project-library files (shared by every chat of the project) matching `query`. */
export function overviewLibraryFiles(
  artifacts: ReadonlyArray<ArtifactEntry>,
  query = ""
): ArtifactEntry[] {
  const matches = matchesQuery(query);
  return artifacts.filter((entry) => artifactCategory(entry) === "library" && matches(entry));
}

/**
 * The chat Overview has something to show: plan steps, a sub-agent, any overview file
 * group (Created · Skill output · Uploaded), a cited source, or the Run log
 * tab. Feeds `inspectorHasContent` — an auto inspector stays closed without
 * it; the shared project library alone does not make a chat non-empty.
 */
export function chatOverviewHasContent(input: {
  todos: ReadonlyArray<TodoItemView>;
  artifacts: ReadonlyArray<ArtifactEntry>;
  sourceCount: number;
  runLogAvailable: boolean;
  /** Sub-agents of the chat (the Overview's Agents section). */
  agentCount?: number;
}): boolean {
  return (
    input.todos.length > 0 ||
    (input.agentCount ?? 0) > 0 ||
    input.sourceCount > 0 ||
    input.runLogAvailable ||
    overviewFileGroups(input.artifacts).length > 0
  );
}

export interface OverviewSource {
  url: string;
  /** Row title: the citation title, else the domain. */
  title: string;
  domain: string;
  target: CitationOpenTarget;
  /** The site's icon: only a loaded page carries one, and it shows on every source of that site. */
  favicon?: string;
}

/**
 * Every source the answers cited, newest answer first, one row per URL.
 * An answer carries the turn's sources itself (runtime `answerSourceList`);
 * URLs the link policy would not open are dropped.
 */
export function collectOverviewSources(messages: unknown): OverviewSource[] {
  if (!Array.isArray(messages)) return [];
  const parsed: ChatMessage[] = [];
  for (const message of messages) {
    const row = readChatMessage(message);
    if (row) parsed.push(row);
  }
  const seen = new Set<string>();
  const sources: OverviewSource[] = [];
  const icons = new Map<string, string>();
  for (let index = parsed.length - 1; index >= 0; index -= 1) {
    const message = parsed[index];
    if (message?.role !== "assistant") continue;
    for (const citation of message.citations ?? []) {
      const target = citationOpenTarget(citation.url);
      if (!target) continue;
      const domain = citationHostLabel(target);
      if (citation.favicon && !icons.has(domain)) icons.set(domain, citation.favicon);
      if (seen.has(citation.url)) continue;
      seen.add(citation.url);
      const title = citation.title?.trim();
      sources.push({ url: citation.url, title: title || domain, domain, target });
    }
  }
  return sources.map((source) => {
    const favicon = source.target.kind === "managedPath" ? undefined : icons.get(source.domain);
    return favicon ? { ...source, favicon } : source;
  });
}
