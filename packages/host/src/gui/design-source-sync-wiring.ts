import path from "node:path";

import { SYSTEM_SYNC_FILE, noteSuppressedError } from "@mokun/runtime";
import type { WorkspaceChangeBatch } from "@mokun/runtime";

import { readChatProjectIndex, type ProjectRecord } from "@mokun/runtime";
import {
  designSourcePlan,
  syncDesignSources,
  touchesDesignSources,
  type SourceBatch,
  type SyncOutcome
} from "@mokun/runtime";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { followKnownReadOnlyRoots, notifyProjectFilesChanged } from "./project-feed.js";

/**
 * Binds `design-source-sync.ts` to the freshness watcher of the projects'
 * read-only roots: a settled change in a root that a design reads is
 * collected per design, debounced (a build or a branch switch is one pass),
 * and handed to the sync when it touches a file the design's system or
 * components came from. Every sync runs in one queue (a component rebuild is a
 * browser render). A design is also checked once when its project is first
 * served, so what changed while Mokun was closed is found by content.
 */

/**
 * Quiet time after the last settled change before a design is synced: longer than the feed's own settle, so one build or checkout is one sync.
 * @provenance design
 */
export const DESIGN_SOURCE_SYNC_DEBOUNCE_MS = 2_000;
/**
 * Paths remembered per root and design while the debounce waits; a larger burst is a checkout and counts as overflow.
 * @provenance cap
 */
const MAX_PENDING_PATHS = 400;

type WiringContext = Pick<
  GuiRuntimeContext,
  "configDir" | "isChatMode" | "projects" | "sessionHost" | "workspaceRoot"
>;

export interface DesignSourceSyncDeps {
  follow?: typeof followKnownReadOnlyRoots;
  sync?: (configDir: string, record: ProjectRecord) => Promise<SyncOutcome | null>;
  /** Test seam — production records the synced design in the project store. The sync wrote the design's sync state. */
  onSynced?: (record: ProjectRecord, outcome: SyncOutcome) => void;
  debounceMs?: number;
}

interface Pending {
  paths: Set<string>;
  overflow: boolean;
}

function designRecord(configDir: string, projectRoot: string): ProjectRecord | undefined {
  return readChatProjectIndex(configDir).projects.find(
    (project) => path.resolve(project.rootPath) === projectRoot
  );
}

/** Add one settled batch of `root` to what the design at `projectRoot` waits to sync. */
function addToPending(
  pending: Map<string, Map<string, Pending>>,
  projectRoot: string,
  root: string,
  batch: WorkspaceChangeBatch
): void {
  const roots = pending.get(projectRoot) ?? new Map<string, Pending>();
  const entry = roots.get(root) ?? { paths: new Set<string>(), overflow: false };
  entry.overflow ||= batch.overflow;
  for (const rel of batch.paths) {
    if (entry.paths.size < MAX_PENDING_PATHS) entry.paths.add(rel);
    else entry.overflow = true;
  }
  roots.set(root, entry);
  pending.set(projectRoot, roots);
}

/** Stops the sync; `syncing` while one is queued or writing a design. */
export type DesignSourceSync = (() => void) & { syncing(): boolean };

/** Syncs run one after another (a component rebuild is a browser render); `syncing` until the last settled. */
function createSyncQueue() {
  let queue: Promise<void> = Promise.resolve();
  let queued = 0;
  return {
    syncing: () => queued > 0,
    enqueue(run: () => Promise<void>): void {
      queued += 1;
      queue = queue
        .then(run)
        .catch((error: unknown) => {
          noteSuppressedError("design-source-sync-wiring.queue", error, "best-effort");
        })
        .finally(() => {
          queued -= 1;
        });
    }
  };
}

/** Start syncing designs with their sources; returns the stop function. No-op outside chat mode. */
export function startDesignSourceSync(
  ctx: WiringContext,
  deps: DesignSourceSyncDeps = {}
): DesignSourceSync {
  if (!ctx.isChatMode) return Object.assign(() => undefined, { syncing: () => false });
  const follow = deps.follow ?? followKnownReadOnlyRoots;
  const sync = deps.sync ?? ((configDir, record) => syncDesignSources(configDir, record));
  const onSynced =
    deps.onSynced ??
    ((record) => notifyProjectFilesChanged(ctx, [path.join(record.rootPath, SYSTEM_SYNC_FILE)]));
  const debounceMs = deps.debounceMs ?? DESIGN_SOURCE_SYNC_DEBOUNCE_MS;

  const pending = new Map<string, Map<string, Pending>>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const caughtUp = new Set<string>();
  const { enqueue, syncing } = createSyncQueue();
  let stopped = false;

  const syncOne = async (projectRoot: string, batches: readonly SourceBatch[] | null) => {
    if (stopped) return;
    const record = designRecord(ctx.configDir, projectRoot);
    const plan = record ? designSourcePlan(ctx.configDir, record) : null;
    if (!record || !plan) return;
    if (batches && !batches.some((batch) => touchesDesignSources(plan, batch))) return;
    const outcome = await sync(ctx.configDir, record);
    if (outcome?.written && !stopped) onSynced(record, outcome);
  };

  const flush = (projectRoot: string): void => {
    timers.delete(projectRoot);
    const roots = pending.get(projectRoot);
    pending.delete(projectRoot);
    if (!roots) return;
    const batches = [...roots].map(([root, entry]) => ({
      root,
      paths: [...entry.paths],
      overflow: entry.overflow
    }));
    enqueue(() => syncOne(projectRoot, batches));
  };

  const onBatch = (root: string, batch: WorkspaceChangeBatch): void => {
    for (const project of ctx.projects.known()) {
      if (!project.designProject) continue;
      if (!project.chat?.readOnlyRoots.some((entry) => path.resolve(entry) === root)) continue;
      addToPending(pending, project.root, root, batch);
      const waiting = timers.get(project.root);
      if (waiting) clearTimeout(waiting);
      const timer = setTimeout(() => flush(project.root), debounceMs);
      timer.unref?.();
      timers.set(project.root, timer);
    }
  };

  const stopFollowing = follow(ctx, onBatch);
  const stopRebuilt = ctx.projects.onRebuilt((project) => {
    if (!project.designProject || caughtUp.has(project.root)) return;
    caughtUp.add(project.root);
    enqueue(() => syncOne(project.root, null));
  });

  const stop = (): void => {
    stopped = true;
    stopFollowing();
    stopRebuilt();
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
    pending.clear();
  };
  return Object.assign(stop, { syncing });
}
