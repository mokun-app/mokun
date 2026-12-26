import { statSync } from "node:fs";
import path from "node:path";

import { PROJECT_DESIGN_SYSTEM_DIR } from "../design/design-pack.js";
import {
  changedTokens,
  codeComponentHashes,
  codeComponentSources,
  designSystemSourceHash,
  resyncCodeComponents,
  snippetHashes,
  systemTokenValues
} from "../design/design-system-code-resync.js";
import { loadCodeDesignSystem } from "../design/project-design-system.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import {
  readSystemSync,
  withSystemChanges,
  writeSystemSync,
  type SystemDrift,
  type SystemSyncState
} from "../design/design-system-drift.js";

import { chatProjectSources } from "../chat/chat-project-context.js";
import { copyRepoSystem, ownedRepoSystem } from "./design-folder-system.js";
import type { ProjectRecord } from "../chat/chat-project-types.js";

/**
 * A design whose system comes from a code workspace stays in step with it. The watcher is the freshness watcher of the
 * project's read-only roots (`project-context.ts` `followKnownReadOnlyRoots`);
 * this module decides what a settled change means for one design:
 *
 * - the workspace's `DESIGN.md` / `design-system/` (the code-surface rule,
 *   `loadCodeDesignSystem`) changed → copied again, only into a design that
 *   still holds that system as its own (`ownedRepoSystem`);
 * - the source file of a code component of the design's catalog changed → that
 *   component is rebuilt (`resyncCodeComponents`), at most
 *   `MAX_RESYNC_COMPONENTS` per sync, the rest stay pending;
 * - what changed is recorded (`SystemSyncState`): pages that use a changed
 *   component or token are reported outdated (`pageDrift`) and the design
 *   notice names the change once. Pages are never rewritten; the workspace is
 *   never written; a design that picked another system is not touched.
 */

/**
 * Components rebuilt per sync: each is a render in the offline browser, so a
 * large change spreads over later syncs (the rest stay pending).
 * @provenance cap
 */
export const MAX_RESYNC_COMPONENTS = 8;

export interface SourceBatch {
  /** The read-only root the batch settled in. */
  root: string;
  /** Root-relative POSIX paths. */
  paths: readonly string[];
  /** The burst was larger than a batch carries. */
  overflow: boolean;
}

/** What a design reads of its sources: where it looks and which files matter to it. */
export interface SourcePlan {
  /** The workspace whose system the design holds as its own. */
  repo: string | null;
  /** Folders the design reads. */
  roots: string[];
  /** Component source files (relative to their codebase). */
  sources: ReadonlySet<string>;
  /** `design-system/tokens.json` exists: stylesheet changes matter. */
  hasTokens: boolean;
  systemDir: string;
}

export interface SyncSeams {
  toolchain?: Parameters<typeof resyncCodeComponents>[0]["toolchain"];
  render?: Parameters<typeof resyncCodeComponents>[0]["render"];
  now?: () => number;
}

export interface SyncOutcome {
  /** The workspace's system was copied again. */
  copied: boolean;
  drift: SystemDrift;
  rebuilt: string[];
  pending: string[];
  /** The sync state on disk changed. */
  written: boolean;
}

/** What `record` reads of its sources; null when it holds nothing a source can change. */
export function designSourcePlan(configDir: string, record: ProjectRecord): SourcePlan | null {
  const repo = ownedRepoSystem(record);
  const systemDir = path.join(record.rootPath, PROJECT_DESIGN_SYSTEM_DIR);
  const sources = new Set(codeComponentSources(systemDir));
  if (!repo && sources.size === 0) return null;
  const roots = chatProjectSources(record.rootPath, configDir).readOnlyRoots.map((root) =>
    path.resolve(root)
  );
  const hasTokens = statSync(path.join(systemDir, "tokens.json"), {
    throwIfNoEntry: false
  })?.isFile();
  return { repo, roots, sources, hasTokens: hasTokens === true, systemDir };
}

/** Does a settled batch touch a file the design's system or components came from? */
export function touchesDesignSources(plan: SourcePlan, batch: SourceBatch): boolean {
  const own = plan.roots.includes(batch.root);
  if (batch.overflow) return own || batch.root === plan.repo;
  return batch.paths.some(
    (rel) =>
      (batch.root === plan.repo && (rel === "DESIGN.md" || rel.startsWith("design-system/"))) ||
      (own && (plan.sources.has(rel) || (plan.hasTokens && rel.toLowerCase().endsWith(".css"))))
  );
}

const unique = (names: readonly string[]): string[] => [...new Set(names)];

/** The system root of a workspace (`loadCodeDesignSystem`'s folder), or null when it has none. */
function repoSystemRoot(repo: string): string | null {
  const system = loadCodeDesignSystem(repo);
  return system ? path.join(repo, ...(system.codeDir ?? "").split("/").filter(Boolean)) : null;
}

/** The sync state a design starts with when it takes a workspace's system: the hashes of that moment. */
export function recordDesignSourceBaseline(record: ProjectRecord): void {
  const repo = ownedRepoSystem(record);
  const root = repo ? repoSystemRoot(repo) : null;
  if (!repo || !root) return;
  const systemDir = path.join(record.rootPath, PROJECT_DESIGN_SYSTEM_DIR);
  writeSystemSync(record.rootPath, {
    ...readSystemSync(record.rootPath),
    system: designSystemSourceHash(root),
    components: codeComponentHashes(systemDir, [repo])
  });
}

interface Recopied {
  copied: boolean;
  system: string | undefined;
  /** Tokens whose value differs after the copy. */
  tokens: string[];
  /** Components whose snippet differs after the copy. */
  components: string[];
}

/** The workspace's system copied again when its sources changed; the tokens and snippets that differ afterwards. */
function recopy(plan: SourcePlan, rootPath: string, state: SystemSyncState): Recopied {
  const kept: Recopied = { copied: false, system: state.system, tokens: [], components: [] };
  const root = plan.repo ? repoSystemRoot(plan.repo) : null;
  if (!plan.repo || !root) return kept;
  const hash = designSystemSourceHash(root);
  // A design without a baseline takes this one: nothing is known to have changed.
  if (state.system === undefined || state.system === hash) return { ...kept, system: hash };
  const tokens = systemTokenValues(plan.systemDir);
  const snippets = snippetHashes(plan.systemDir);
  if (!copyRepoSystem(plan.repo, rootPath)) return kept;
  const now = snippetHashes(plan.systemDir);
  return {
    copied: true,
    system: hash,
    tokens: changedTokens(tokens, systemTokenValues(plan.systemDir)),
    components: Object.keys(now).filter((id) => snippets[id] !== now[id])
  };
}

/**
 * One sync of `record` against its sources, by content (a touch changes
 * nothing). Null when the design holds nothing a source can change. Fail open:
 * an error leaves the design as it was and is noted.
 */
export async function syncDesignSources(
  configDir: string,
  record: ProjectRecord,
  seams: SyncSeams = {}
): Promise<SyncOutcome | null> {
  const plan = designSourcePlan(configDir, record);
  if (!plan) return null;
  const state = readSystemSync(record.rootPath);
  try {
    const system = recopy(plan, record.rootPath, state);
    const resync = await resyncCodeComponents({
      systemDir: plan.systemDir,
      roots: plan.roots,
      hashes: state.components,
      pending: state.pending,
      // A copy puts the workspace's own snippets back: what was rebuilt here is rebuilt again.
      force: system.copied ? state.rebuilt : [],
      limit: MAX_RESYNC_COMPONENTS,
      refreshTokens: plan.hasTokens,
      ...(seams.toolchain !== undefined ? { toolchain: seams.toolchain } : {}),
      ...(seams.render ? { render: seams.render } : {})
    });
    const drift: SystemDrift = {
      components: unique([...system.components, ...resync.changed]),
      tokens: unique([...system.tokens, ...resync.tokens])
    };
    const next: SystemSyncState = {
      ...withSystemChanges(state, drift, (seams.now ?? Date.now)()),
      ...(system.system !== undefined ? { system: system.system } : {}),
      components: resync.hashes,
      pending: resync.pending,
      rebuilt: system.copied ? resync.rebuilt : unique([...state.rebuilt, ...resync.rebuilt])
    };
    const written = JSON.stringify(next) !== JSON.stringify(state);
    if (written) writeSystemSync(record.rootPath, next);
    return {
      copied: system.copied,
      drift,
      rebuilt: resync.rebuilt,
      pending: resync.pending,
      written
    };
  } catch (error) {
    noteSuppressedError("design-source-sync.run", error, "best-effort");
    return null;
  }
}
