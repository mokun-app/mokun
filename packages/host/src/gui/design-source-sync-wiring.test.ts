import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import type { WorkspaceChangeBatch } from "@mokun/runtime";

import {
  DESIGN_SOURCE_SYNC_DEBOUNCE_MS,
  startDesignSourceSync
} from "./design-source-sync-wiring.js";
import type { SyncOutcome } from "@mokun/runtime";
import { openRepoInDesign } from "@mokun/runtime";
import { ProjectContexts } from "@mokun/runtime";

const dirs: string[] = [];

function tempDir(): string {
  const dir = makeTempDirSync("mokun-design-source-wiring-");
  dirs.push(dir);
  return dir;
}

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

const outcome: SyncOutcome = {
  copied: true,
  drift: { components: [], tokens: ["brand"] },
  rebuilt: [],
  pending: [],
  written: true
};

function setup() {
  const pack = tempDir();
  write(
    path.join(pack, "index.json"),
    JSON.stringify({
      outputTypes: { auto: { skill: "design-auto" } },
      templates: [],
      designSystems: []
    })
  );
  vi.stubEnv("MOKUN_DESIGN_PACK_DIR", pack);
  const configDir = tempDir();
  const repo = path.join(tempDir(), "orchard");
  write(path.join(repo, "DESIGN.md"), "# Orchard\n");
  write(path.join(repo, "design-system", "tokens.css"), ":root { --leaf: #2d6a4f; }\n");
  write(path.join(repo, "src", "main.ts"), "export {};\n");
  const project = openRepoInDesign(configDir, { workspaceRoot: repo }).project!;

  let listener: (root: string, batch: WorkspaceChangeBatch) => void = () => undefined;
  const stopFollowing = vi.fn();
  const rebuilt: Array<(project: unknown) => void> = [];
  const context = {
    root: path.resolve(project.workspaceRoot),
    designProject: true,
    chat: { readOnlyRoots: [repo] }
  };
  const ctx = {
    configDir,
    isChatMode: true,
    workspaceRoot: configDir,
    sessionHost: {},
    projects: {
      known: () => [context],
      onRebuilt: (fn: (project: unknown) => void) => {
        rebuilt.push(fn);
        return () => undefined;
      }
    } as unknown as ProjectContexts
  };
  const sync = vi.fn(async (): Promise<SyncOutcome | null> => outcome);
  const onSynced = vi.fn();
  const stop = startDesignSourceSync(ctx as never, {
    follow: ((_ctx: unknown, fn: typeof listener) => {
      listener = fn;
      return stopFollowing;
    }) as never,
    sync,
    onSynced
  });
  const batch = (paths: string[], overflow = false): WorkspaceChangeBatch => ({
    revision: 1,
    paths,
    overflow
  });
  return {
    configDir,
    repo,
    project,
    listener: () => listener,
    sync,
    onSynced,
    stop,
    stopFollowing,
    rebuilt,
    context,
    batch
  };
}

describe("startDesignSourceSync", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it("syncs a design once for a burst of settled changes, after the debounce", async () => {
    const { repo, listener, sync, onSynced, batch, stop } = setup();
    listener()(repo, batch(["design-system/tokens.css"]));
    await vi.advanceTimersByTimeAsync(DESIGN_SOURCE_SYNC_DEBOUNCE_MS - 1);
    listener()(repo, batch(["DESIGN.md"]));
    await vi.advanceTimersByTimeAsync(DESIGN_SOURCE_SYNC_DEBOUNCE_MS - 1);
    expect(sync).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);

    expect(sync).toHaveBeenCalledTimes(1);
    expect(onSynced).toHaveBeenCalledTimes(1);
    stop();
  });

  it("says it is syncing while a queued sync writes, and no longer after it threw", async () => {
    const { repo, listener, sync, batch, stop } = setup();
    let fail!: (error: Error) => void;
    sync.mockImplementationOnce(() => new Promise((_resolve, reject) => (fail = reject)));
    listener()(repo, batch(["DESIGN.md"]));
    expect(stop.syncing()).toBe(false);
    await vi.advanceTimersByTimeAsync(DESIGN_SOURCE_SYNC_DEBOUNCE_MS);
    expect(stop.syncing()).toBe(true);
    fail(new Error("render broke"));
    await vi.advanceTimersByTimeAsync(0);
    expect(stop.syncing()).toBe(false);
    stop();
  });

  it("does nothing for a change in files the design's system did not come from", async () => {
    const { repo, listener, sync, batch, stop } = setup();
    listener()(repo, batch(["src/main.ts", "README.md"]));
    await vi.advanceTimersByTimeAsync(DESIGN_SOURCE_SYNC_DEBOUNCE_MS * 2);
    expect(sync).not.toHaveBeenCalled();
    stop();
  });

  it("ignores a root no design reads", async () => {
    const { listener, sync, batch, stop } = setup();
    listener()(tempDir(), batch(["DESIGN.md"]));
    await vi.advanceTimersByTimeAsync(DESIGN_SOURCE_SYNC_DEBOUNCE_MS * 2);
    expect(sync).not.toHaveBeenCalled();
    stop();
  });

  it("checks a design once when its project is first served, by content", async () => {
    const { rebuilt, context, sync, stop } = setup();
    for (const fn of rebuilt) fn(context);
    for (const fn of rebuilt) fn(context);
    await vi.advanceTimersByTimeAsync(0);
    expect(sync).toHaveBeenCalledTimes(1);
    stop();
  });

  it("reports nothing when the sync wrote nothing, and stops cleanly", async () => {
    const { repo, listener, sync, onSynced, batch, stop, stopFollowing } = setup();
    sync.mockResolvedValueOnce({ ...outcome, written: false });
    listener()(repo, batch(["DESIGN.md"]));
    await vi.advanceTimersByTimeAsync(DESIGN_SOURCE_SYNC_DEBOUNCE_MS);
    expect(sync).toHaveBeenCalledTimes(1);
    expect(onSynced).not.toHaveBeenCalled();

    listener()(repo, batch(["DESIGN.md"]));
    stop();
    await vi.advanceTimersByTimeAsync(DESIGN_SOURCE_SYNC_DEBOUNCE_MS * 2);
    expect(sync).toHaveBeenCalledTimes(1);
    expect(stopFollowing).toHaveBeenCalled();
  });
});
