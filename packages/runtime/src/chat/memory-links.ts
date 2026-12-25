/**
 * Resolve a workspace's `memoryLinks` into workspace hashes + labels — the
 * only way a workspace reads another one's memories (read-only; writes stay on
 * the active workspace). A chat project keeps its links in the manifest as
 * project ids, a code workspace in `.mokun/settings.json`; an entry is a chat
 * project id, an absolute workspace folder, or the legacy unscoped bucket.
 */
import fs from "node:fs";
import path from "node:path";

import { LEGACY_UNSCOPED_WORKSPACE_HASH } from "../memory/workspace-scope.js";
import { normalizeMemoryLinkIds } from "../memory/memory-link-scope.js";
import { readChatProjectIndex } from "./chat-project-index.js";
import type { ProjectRecord } from "./chat-project-types.js";
import { canonicalizePath, hashWorkspace } from "../utils/canonical-path.js";

export type ResolvedMemoryLinks = {
  hashes: string[];
  /** workspaceHash → display name (for injection provenance). */
  labels: Record<string, string>;
  /** Resolved link target names (for the chat system summary). */
  linkedProjectNames: string[];
};

const LEGACY_BUCKET_LABEL = "earlier memories";

/** A design keeps no memory (`memoryEnabledFor`), so it is never a link target. */
function designProjectIds(projects: ReadonlyArray<ProjectRecord>): Set<string> {
  return new Set(projects.filter((project) => project.design).map((project) => project.id));
}

/**
 * The links a project may store: normalized, with every design dropped — and
 * none for a design itself, which reads no memory.
 */
export function admitMemoryLinks(
  configDir: string,
  self: Pick<ProjectRecord, "id" | "design">,
  memoryLinks: unknown
): string[] {
  if (self.design || !Array.isArray(memoryLinks)) return [];
  const designs = designProjectIds(readChatProjectIndex(configDir).projects);
  return normalizeMemoryLinkIds(
    memoryLinks.filter((id) => typeof id !== "string" || !designs.has(id.trim())),
    self.id
  );
}

function hashesForRoot(rootPath: string): string[] {
  if (!rootPath || !fs.existsSync(rootPath)) return [];
  const root = canonicalizePath(rootPath);
  return [hashWorkspace(root)];
}

/**
 * Resolve `memoryLinks` → hashes/labels. Missing / deleted / self / design
 * entries are skipped. Flat links only (no transitive expansion).
 */
export function resolveMemoryLinks(input: {
  configDir: string | undefined;
  /** The linking workspace: its chat project id and/or its folder (never linked to itself). */
  self: { projectId?: string | undefined; root?: string | undefined };
  memoryLinks: unknown;
}): ResolvedMemoryLinks {
  const linkIds = normalizeMemoryLinkIds(input.memoryLinks, input.self.projectId);
  if (linkIds.length === 0) return { hashes: [], labels: {}, linkedProjectNames: [] };

  const selfRoot = input.self.root ? canonicalizePath(input.self.root) : undefined;
  const projects = input.configDir ? readChatProjectIndex(input.configDir).projects : [];
  const byId = new Map(projects.map((project) => [project.id, project]));
  const designs = designProjectIds(projects);

  const hashes = new Set<string>();
  const labels: Record<string, string> = {};
  const linkedProjectNames: string[] = [];

  for (const id of linkIds) {
    if (id === LEGACY_UNSCOPED_WORKSPACE_HASH) {
      hashes.add(id);
      labels[id] = LEGACY_BUCKET_LABEL;
      linkedProjectNames.push(LEGACY_BUCKET_LABEL);
      continue;
    }
    if (designs.has(id)) continue;
    const project = byId.get(id);
    const rootPath = path.isAbsolute(id)
      ? id
      : project?.rootPath?.trim() ||
        (input.configDir ? path.join(input.configDir, "Chat Projects", "Projects", id) : "");
    if (!rootPath || !fs.existsSync(rootPath)) continue;
    if (selfRoot && canonicalizePath(rootPath) === selfRoot) continue;

    const name = project?.name?.trim() || path.basename(rootPath);
    linkedProjectNames.push(name);
    for (const hash of hashesForRoot(rootPath)) {
      hashes.add(hash);
      labels[hash] = name;
    }
  }

  return {
    hashes: Array.from(hashes),
    labels,
    linkedProjectNames
  };
}
