import { describe, expect, it, vi } from "vitest";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  readWorkspaceScanCache,
  resolveWorkspaceScanCacheKey,
  writeWorkspaceScanCache
} from "./workspace-scan-cache.js";
import { detectTaskHarnessContext } from "./greenfield-task-detection.js";
import { scanWorkspaceBootstrapSnapshot } from "./workspace-occupancy.js";
import { makeTempDir } from "@mokun/core/test-support";

/** Warm-submit harness bootstrap budget (model latency excluded). */
const SUBMIT_BOOTSTRAP_BUDGET_MS = 500;

async function writeLargeExistingRepo(
  root: string,
  packageCount: number,
  filesPerPackage: number
): Promise<void> {
  await writeFile(path.join(root, "package.json"), '{"name":"large-demo"}', "utf8");
  const batch: Promise<void>[] = [];
  for (let pkg = 0; pkg < packageCount; pkg++) {
    const pkgDir = path.join(root, "packages", `pkg-${pkg}`, "src");
    await mkdir(pkgDir, { recursive: true });
    for (let file = 0; file < filesPerPackage; file++) {
      batch.push(
        writeFile(path.join(pkgDir, `mod-${file}.ts`), `export const v = ${file};\n`, "utf8")
      );
      if (batch.length >= 64) {
        await Promise.all(batch);
        batch.length = 0;
      }
    }
  }
  if (batch.length > 0) await Promise.all(batch);
}

describe("workspace-scan-cache (WS-J)", () => {
  it("returns the same snapshot for an unchanged workspace key", async () => {
    const root = await makeTempDir("mokun-scan-cache-");
    await writeFile(path.join(root, "package.json"), '{"name":"demo"}', "utf8");

    const key = await resolveWorkspaceScanCacheKey(root);
    writeWorkspaceScanCache(key, {
      occupancy: "existing",
      specMarkdownPaths: ["spec.md"],
      codeFileSampleCount: 3
    });

    const hit = readWorkspaceScanCache(key);
    expect(hit?.occupancy).toBe("existing");
    expect(hit?.specMarkdownPaths).toEqual(["spec.md"]);
    expect(hit?.codeFileSampleCount).toBe(3);
  });

  it("detectTaskHarnessContext reports cache hits on the second submit", async () => {
    const root = await makeTempDir("mokun-scan-cache-");
    await writeFile(path.join(root, "README.md"), "# demo", "utf8");

    const onScanCacheHit = vi.fn();
    await detectTaskHarnessContext({
      workspaceRoot: root,
      userMessage: "fix the readme"
    });
    await detectTaskHarnessContext({
      workspaceRoot: root,
      userMessage: "continue polishing docs",
      onScanCacheHit
    });

    expect(onScanCacheHit).toHaveBeenCalledWith("workspace_scan");
  });

  it("cache key stays stable when the bootstrap creates harness-owned state", async () => {
    // The class this pins: LoopTurnContext.bootstrap writes `.mokun/` AFTER the
    // scan. A naive root mtime key flipped on every cold submit, so the warm
    // path paid a full rescan forever (WS-J regression).
    const root = await makeTempDir("mokun-scan-harness-owned-");
    await writeFile(path.join(root, "package.json"), '{"name":"demo"}', "utf8");
    await writeFile(path.join(root, "mod.ts"), "export const v = 1;\n", "utf8");

    await detectTaskHarnessContext({ workspaceRoot: root, userMessage: "fix the readme" });
    const keyBefore = await resolveWorkspaceScanCacheKey(root);

    await mkdir(path.join(root, ".mokun"), { recursive: true });
    await writeFile(
      path.join(root, ".mokun", "project-map.json"),
      '{"version":1,"entries":[],"conventions":{}}',
      "utf8"
    );

    const keyAfter = await resolveWorkspaceScanCacheKey(root);
    expect(keyAfter).toBe(keyBefore);

    // Non-harness top-level changes still invalidate (strict superset of the
    // old root-mtime signal).
    await writeFile(path.join(root, "notes.md"), "# changed tree", "utf8");
    expect(await resolveWorkspaceScanCacheKey(root)).not.toBe(keyAfter);
  });
});

describe("scanWorkspaceBootstrapSnapshot (WS-J)", () => {
  it("uses manifest fast path on large existing repos", async () => {
    const root = await makeTempDir("mokun-scan-manifest-");
    await writeLargeExistingRepo(root, 40, 50);

    const start = performance.now();
    const snapshot = await scanWorkspaceBootstrapSnapshot(root);
    const elapsed = performance.now() - start;

    expect(snapshot.occupancy).toBe("existing");
    expect(snapshot.codeFileSampleCount).toBe(3);
    expect(elapsed).toBeLessThan(SUBMIT_BOOTSTRAP_BUDGET_MS);
  });
});

describe("BootstrapTimer", () => {
  it("records phase durations and cache hits", async () => {
    const { BootstrapTimer } = await import("./bootstrap-timing.js");
    const timer = new BootstrapTimer();
    await timer.measure("task_harness", async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
    timer.recordCacheHit("workspace_scan");
    const result = timer.finish();
    expect(result.totalMs).toBeGreaterThanOrEqual(4);
    expect(result.phases.some((p) => p.phase === "task_harness")).toBe(true);
    expect(result.cacheHits).toContain("workspace_scan");
  });
});

describe("LoopTurnContext.bootstrap warm path (WS-J)", () => {
  it("stays under submit bootstrap budget on a 10k-file repo after cache warm", async () => {
    const root = await makeTempDir("mokun-bootstrap-large-");
    await writeLargeExistingRepo(root, 100, 100);

    const { LoopTurnContext } = await import("./orchestrator/loop-turn/loop-turn-context.js");

    await LoopTurnContext.bootstrap({
      workspaceRoot: root,
      getHistory: () => [{ role: "user", content: "fix types in pkg-1" }],
      addSystemMessage: () => {},
      providerUrl: "http://127.0.0.1:8080"
    });

    const ctx = await LoopTurnContext.bootstrap({
      workspaceRoot: root,
      getHistory: () => [{ role: "user", content: "continue the refactor" }],
      addSystemMessage: () => {},
      providerUrl: "http://127.0.0.1:8080"
    });

    expect(ctx.bootstrapRecord.bootstrapTiming?.cacheHits).toContain("workspace_scan");
    expect(ctx.bootstrapRecord.bootstrapTiming?.totalMs).toBeLessThan(SUBMIT_BOOTSTRAP_BUDGET_MS);
  }, 120_000);
});
