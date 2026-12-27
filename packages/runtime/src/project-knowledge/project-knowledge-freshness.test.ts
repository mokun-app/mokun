import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { ProjectKnowledgeFreshnessService } from "./project-knowledge-freshness.js";
import { MAX_TARGETED_PATHS_PER_PASS } from "./project-knowledge-freshness-options.js";
import { KnowledgeWorkerCrashedError } from "./project-knowledge-errors.js";
import { resolveCandidateForPath } from "./project-knowledge-helpers.js";
import type { KnowledgeSyncOptions } from "./project-knowledge-index-types.js";
import type {
  ProjectKnowledgeSource,
  ProjectKnowledgeStatus,
  ProjectKnowledgeSyncControl
} from "./project-knowledge-types.js";

const ROOT = path.resolve("/tmp/mokun-freshness-fixture");
const SOURCES: ProjectKnowledgeSource[] = [{ path: ROOT, kind: "code" }];

const emptyStatus: ProjectKnowledgeStatus = {
  fileCount: 0,
  chunkCount: 0,
  lastIndexedAt: null,
  lastError: null
};

function fakeIndex() {
  const fullSyncs: ProjectKnowledgeSource[][] = [];
  const targeted: string[][] = [];
  return {
    fullSyncs,
    targeted,
    index: {
      sync: async (sources: ProjectKnowledgeSource[]) => {
        fullSyncs.push(sources);
        return emptyStatus;
      },
      syncPaths: async (paths: Iterable<string>) => {
        targeted.push([...paths]);
        return emptyStatus;
      }
    }
  };
}

function makeService(
  overrides: Partial<ConstructorParameters<typeof ProjectKnowledgeFreshnessService>[0]> = {}
) {
  const fake = fakeIndex();
  const service = new ProjectKnowledgeFreshnessService({
    workspaceRoot: ROOT,
    index: fake.index,
    getSources: () => SOURCES,
    debounceMs: 1,
    // Long enough that no test trips the timers accidentally.
    reconcileIntervalMs: 60_000,
    initialSyncDelayMs: 60_000,
    watch: () => ({ stop: () => {} }),
    ...overrides
  });
  return { ...fake, service };
}

describe("project knowledge freshness service", () => {
  it("re-indexes only the changed paths, not the whole workspace", async () => {
    const { service, targeted, fullSyncs } = makeService();
    service.notifyChanged([path.join(ROOT, "src/a.ts")]);
    await service.flush();

    expect(fullSyncs).toEqual([]);
    expect(targeted).toEqual([[path.join(ROOT, "src/a.ts")]]);
    service.stop();
  });

  it("coalesces a burst into a single pass", async () => {
    const { service, targeted } = makeService();
    service.notifyChanged([path.join(ROOT, "a.ts")]);
    service.notifyChanged([path.join(ROOT, "b.ts")]);
    service.notifyChanged([path.join(ROOT, "a.ts")]);
    await service.flush();

    expect(targeted).toHaveLength(1);
    expect(targeted[0]).toHaveLength(2);
    service.stop();
  });

  it("resolves relative watcher paths against the workspace root", async () => {
    const { service, targeted } = makeService();
    service.notifyChanged(["src/rel.ts"]);
    await service.flush();

    expect(targeted[0]).toEqual([path.join(ROOT, "src/rel.ts")]);
    service.stop();
  });

  it("falls back to a full reconcile when the burst is too large to target", async () => {
    const { service, targeted, fullSyncs } = makeService();
    const many = Array.from({ length: MAX_TARGETED_PATHS_PER_PASS + 5 }, (_, i) =>
      path.join(ROOT, `f${i}.ts`)
    );
    service.notifyChanged(many);
    await service.flush();

    expect(fullSyncs).toHaveLength(1);
    expect(targeted).toEqual([]);
    service.stop();
  });

  it("reconciles when a directory disappears — per-file events never arrive", async () => {
    let emit: ((event: { event: string; path: string }) => void) | null = null;
    const { service, fullSyncs } = makeService({
      watch: (_root, onEvent) => {
        emit = onEvent;
        return { stop: () => {} };
      }
    });
    service.start();
    emit!({ event: "unlinkDir", path: "src/gone" });
    await service.flush();

    expect(fullSyncs).toHaveLength(1);
    service.stop();
  });

  it("does nothing when no sources are configured", async () => {
    const { service, targeted, fullSyncs } = makeService({ getSources: () => [] });
    service.notifyChanged([path.join(ROOT, "a.ts")]);
    await service.flush();

    expect(targeted).toEqual([]);
    expect(fullSyncs).toEqual([]);
    service.stop();
  });

  it("stops indexing after stop()", async () => {
    const { service, targeted } = makeService();
    service.stop();
    service.notifyChanged([path.join(ROOT, "a.ts")]);
    await service.flush();

    expect(targeted).toEqual([]);
  });

  it("keeps running after a failing pass", async () => {
    let calls = 0;
    const { service } = makeService({
      index: {
        sync: async () => emptyStatus,
        syncPaths: async () => {
          calls++;
          throw new Error("disk gone");
        }
      },
      onError: () => {}
    });
    service.notifyChanged([path.join(ROOT, "a.ts")]);
    await service.flush();
    service.notifyChanged([path.join(ROOT, "b.ts")]);
    await service.flush();

    expect(calls).toBe(2);
    service.stop();
  });

  it("reconciles again once the index worker is back after losing a pass", async () => {
    const errors: unknown[] = [];
    const fullSyncs: ProjectKnowledgeSource[][] = [];
    const targeted: string[][] = [];
    let crashed = false;
    const { service } = makeService({
      index: {
        sync: async (sources: ProjectKnowledgeSource[]) => {
          fullSyncs.push(sources);
          return emptyStatus;
        },
        syncPaths: async (paths: Iterable<string>) => {
          targeted.push([...paths]);
          if (!crashed) {
            crashed = true;
            throw new KnowledgeWorkerCrashedError("The index worker stopped", 5);
          }
          return emptyStatus;
        }
      },
      onError: (error) => errors.push(error)
    });
    service.notifyChanged([path.join(ROOT, "a.ts")]);
    await service.flush();

    expect(errors).toHaveLength(1);
    expect(fullSyncs).toEqual([]);
    // The lost paths come back through the reconcile that the crash armed.
    await expect.poll(() => fullSyncs.length).toBe(1);
    service.stop();
  });

  it("does not retry a failure that is not a lost worker", async () => {
    const { service, fullSyncs } = makeService({
      index: {
        sync: async () => emptyStatus,
        syncPaths: async () => {
          throw new Error("disk gone");
        }
      },
      onError: () => {}
    });
    service.notifyChanged([path.join(ROOT, "a.ts")]);
    await service.flush();
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(fullSyncs).toEqual([]);
    service.stop();
  });
});

describe("control handed to a reconcile", () => {
  it("answers each wait with a snapshot of the priority paths and holds the pass while paused", async () => {
    const controls: ProjectKnowledgeSyncControl[] = [];
    const { service } = makeService({
      index: {
        sync: async (_sources: ProjectKnowledgeSource[], options?: KnowledgeSyncOptions) => {
          if (options?.control) controls.push(options.control);
          return emptyStatus;
        },
        syncPaths: async () => emptyStatus
      }
    });
    service.sourcesChanged();
    await service.flush();
    const control = controls[0]!;
    const first = path.join(ROOT, "src/first.ts");
    const second = path.join(ROOT, "src/second.ts");

    service.prioritize([first]);
    const snapshot = await control.waitIfPaused();
    expect([...snapshot]).toEqual([first]);
    service.prioritize([second]);
    expect(snapshot.has(second)).toBe(false);

    service.setPaused(true);
    let released = false;
    const held = control.waitIfPaused().then((paths) => {
      released = true;
      return paths;
    });
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(released).toBe(false);
    service.setPaused(false);
    expect(new Set(await held)).toEqual(new Set([first, second]));
    service.stop();
  });
});

describe("persisted pause", () => {
  function pausableIndex(initiallyPaused: boolean) {
    const fake = fakeIndex();
    const saved: boolean[] = [];
    const cleared: number[] = [];
    return {
      ...fake,
      saved,
      cleared,
      index: {
        ...fake.index,
        isPaused: async () => initiallyPaused,
        setPaused: async (paused: boolean) => {
          saved.push(paused);
        },
        clear: async () => {
          cleared.push(1);
        }
      }
    };
  }

  function serviceOver(index: ReturnType<typeof pausableIndex>["index"]) {
    return new ProjectKnowledgeFreshnessService({
      workspaceRoot: ROOT,
      index,
      getSources: () => SOURCES,
      debounceMs: 1,
      watch: () => ({ stop: () => {} })
    });
  }

  it("starts nothing while paused, keeps the queue, and drains it on resume", async () => {
    const fake = pausableIndex(false);
    const service = serviceOver(fake.index);
    service.setPaused(true);
    expect(fake.saved).toEqual([true]);

    service.notifyChanged([path.join(ROOT, "a.ts")]);
    service.sourcesChanged();
    await service.flush();
    expect(fake.fullSyncs).toEqual([]);
    expect(fake.targeted).toEqual([]);

    service.setPaused(false);
    expect(fake.saved).toEqual([true, false]);
    await service.flush();
    // The queued reconcile covers the queued path; nothing is lost.
    expect(fake.fullSyncs).toHaveLength(1);
    service.stop();
  });

  it("comes up paused when the index says the user stopped it", async () => {
    const fake = pausableIndex(true);
    const service = serviceOver(fake.index);
    service.sourcesChanged();
    await service.flush();
    expect(service.isPaused()).toBe(true);
    expect(fake.fullSyncs).toEqual([]);
    service.stop();
    // Shutting down is not a resume: the stored pause stays.
    expect(fake.saved).toEqual([]);
  });

  it("holds its first pass until the stored pause has arrived", async () => {
    const fake = pausableIndex(true);
    let release: (paused: boolean) => void = () => undefined;
    const stored = new Promise<boolean>((resolve) => {
      release = resolve;
    });
    const service = serviceOver({ ...fake.index, isPaused: () => stored });
    service.sourcesChanged();
    const flushed = service.flush();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fake.fullSyncs).toEqual([]);

    release(true);
    await flushed;
    expect(service.isPaused()).toBe(true);
    expect(fake.fullSyncs).toEqual([]);
    service.stop();
  });

  it("runs the first pass once the stored pause is off", async () => {
    const fake = pausableIndex(false);
    let release: (paused: boolean) => void = () => undefined;
    const stored = new Promise<boolean>((resolve) => {
      release = resolve;
    });
    const service = serviceOver({ ...fake.index, isPaused: () => stored });
    service.sourcesChanged();
    const flushed = service.flush();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fake.fullSyncs).toEqual([]);

    release(false);
    await flushed;
    expect(fake.fullSyncs).toHaveLength(1);
    service.stop();
  });

  it("lets a resume chosen before the stored pause arrived win over it", async () => {
    const fake = pausableIndex(true);
    const service = serviceOver(fake.index);
    service.setPaused(false);
    service.sourcesChanged();
    await service.flush();
    expect(fake.saved).toEqual([false]);
    expect(service.isPaused()).toBe(false);
    expect(fake.fullSyncs).toHaveLength(1);
    service.stop();
  });

  it("clears and stays paused, or clears and rebuilds", async () => {
    const stay = pausableIndex(false);
    const paused = serviceOver(stay.index);
    await paused.clearIndex({ rebuild: false });
    await paused.flush();
    expect(stay.cleared).toHaveLength(1);
    expect(paused.isPaused()).toBe(true);
    expect(stay.fullSyncs).toEqual([]);
    paused.stop();

    const rebuild = pausableIndex(false);
    const service = serviceOver(rebuild.index);
    await service.clearIndex({ rebuild: true });
    await service.flush();
    expect(rebuild.cleared).toHaveLength(1);
    expect(service.isPaused()).toBe(false);
    expect(rebuild.saved.at(-1)).toBe(false);
    expect(rebuild.fullSyncs).toHaveLength(1);
    service.stop();
  });
});

describe("orphan prune after a reconcile", () => {
  function pruningService(retained: () => string[] | null) {
    const pruned: string[][] = [];
    const fake = fakeIndex();
    const service = new ProjectKnowledgeFreshnessService({
      workspaceRoot: ROOT,
      index: {
        ...fake.index,
        pruneOutside: async (roots: readonly string[]) => {
          pruned.push([...roots]);
          return { files: 0, chunks: 0 };
        }
      },
      getSources: () => SOURCES,
      getRetainedRoots: retained,
      debounceMs: 1,
      watch: () => ({ stop: () => {} })
    });
    return { service, pruned };
  }

  it("prunes outside the retained roots plus the live sources", async () => {
    const { service, pruned } = pruningService(() => ["/projects/alpha"]);
    service.sourcesChanged();
    await service.flush();
    expect(pruned).toEqual([["/projects/alpha", ROOT]]);
    service.stop();
  });

  it("never prunes when the roots are unknown or empty", async () => {
    for (const roots of [null, []] as const) {
      const { service, pruned } = pruningService(() => (roots ? [...roots] : null));
      service.sourcesChanged();
      await service.flush();
      expect(pruned).toEqual([]);
      service.stop();
    }
  });

  it("does not prune after a targeted pass", async () => {
    const { service, pruned } = pruningService(() => ["/projects/alpha"]);
    service.notifyChanged([path.join(ROOT, "a.ts")]);
    await service.flush();
    expect(pruned).toEqual([]);
    service.stop();
  });
});

describe("resolveCandidateForPath", () => {
  it("maps a workspace file to its source label and kind", () => {
    const candidate = resolveCandidateForPath(path.join(ROOT, "src/app.ts"), SOURCES);
    expect(candidate).toEqual({
      path: path.join(ROOT, "src/app.ts"),
      label: path.join("src", "app.ts"),
      kind: "code"
    });
  });

  it("refuses paths outside every configured source", () => {
    expect(resolveCandidateForPath("/elsewhere/secret.ts", SOURCES)).toBeNull();
  });

  it("refuses ignored directories and non-indexable extensions", () => {
    expect(resolveCandidateForPath(path.join(ROOT, "node_modules/x/i.ts"), SOURCES)).toBeNull();
    expect(resolveCandidateForPath(path.join(ROOT, "src/logo.png"), SOURCES)).toBeNull();
    expect(resolveCandidateForPath(path.join(ROOT, ".git/config.ts"), SOURCES)).toBeNull();
  });

  it("admits pictures (OCR) from document sources only, never from code sources", () => {
    const sources: ProjectKnowledgeSource[] = [
      { path: ROOT, kind: "code" },
      { path: path.join(ROOT, "scans"), kind: "document", label: "scans" }
    ];
    expect(resolveCandidateForPath(path.join(ROOT, "src/logo.png"), sources)).toBeNull();
    expect(resolveCandidateForPath(path.join(ROOT, "scans/receipt.png"), sources)).toMatchObject({
      kind: "document"
    });
  });

  it("prefers the most specific source when they nest", () => {
    const nested: ProjectKnowledgeSource[] = [
      { path: ROOT, kind: "code" },
      { path: path.join(ROOT, "docs"), kind: "document", label: "docs" }
    ];
    const candidate = resolveCandidateForPath(path.join(ROOT, "docs/guide.md"), nested);
    expect(candidate?.kind).toBe("document");
    expect(candidate?.label).toBe(path.join("docs", "guide.md"));
  });
});

describe("indexing()", () => {
  it("is true while a pass runs and false once it ended or was paused", async () => {
    let finish!: () => void;
    const { service } = makeService({
      index: {
        sync: () => new Promise((resolve) => (finish = () => resolve(emptyStatus))),
        syncPaths: async () => emptyStatus
      }
    });
    expect(service.indexing()).toBe(false);
    service.sourcesChanged();
    const pass = service.flush();
    await vi.waitFor(() => expect(finish).toBeDefined());
    expect(service.indexing()).toBe(true);
    service.setPaused(true);
    expect(service.indexing()).toBe(false);
    service.setPaused(false);
    expect(service.indexing()).toBe(true);
    service.stop();
    finish();
    await pass;
    expect(service.indexing()).toBe(false);
  });
});
