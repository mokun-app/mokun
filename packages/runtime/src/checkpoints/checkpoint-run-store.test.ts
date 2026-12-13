import { existsSync, mkdirSync, readdirSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { CheckpointRunStore, RUN_PRUNE_GRACE_MS } from "./checkpoint-run-store.js";
import type { CheckpointManifest } from "./checkpoint-types.js";

function manifest(runId: string, startedAt: number, sessionId: string): CheckpointManifest {
  return { runId, label: runId, startedAt, sessionId, files: [], shellRan: true };
}

function makeStore(): CheckpointRunStore {
  return new CheckpointRunStore(path.join(makeTempDirSync("mokun-run-store-"), "cp"));
}

/** Pretend the run last changed `ageMs` ago. */
function age(store: CheckpointRunStore, runId: string, ageMs: number): void {
  const when = new Date(Date.now() - ageMs);
  utimesSync(path.join(store.runDir(runId), "manifest.json"), when, when);
}

const OLD = RUN_PRUNE_GRACE_MS * 2;

describe("CheckpointRunStore.write", () => {
  it("replaces the manifest without leaving temp files behind", () => {
    const store = makeStore();
    store.write(manifest("run-1-aaaa", 1, "chat-a"));
    store.write({ ...manifest("run-1-aaaa", 1, "chat-a"), label: "second" });
    expect(store.read("run-1-aaaa")?.label).toBe("second");
    expect(readdirSync(store.runDir("run-1-aaaa"))).toEqual(["manifest.json"]);
  });
});

describe("CheckpointRunStore.prune", () => {
  it("keeps another conversation's recently active run when the store-wide cap is exceeded", () => {
    const store = makeStore();
    // Cap of 2 overall: chat-b's active run is the oldest by start time.
    store.write(manifest("run-1-bbbb", 1, "chat-b"));
    store.write(manifest("run-2-aaaa", 2, "chat-a"));
    store.write(manifest("run-3-aaaa", 3, "chat-a"));
    age(store, "run-2-aaaa", OLD);
    age(store, "run-3-aaaa", OLD);

    store.prune(5, 2);

    expect(store.list().map((run) => run.runId)).toContain("run-1-bbbb");
  });

  it("still enforces the store-wide cap on runs idle past the grace", () => {
    const store = makeStore();
    store.write(manifest("run-1-bbbb", 1, "chat-b"));
    store.write(manifest("run-2-aaaa", 2, "chat-a"));
    age(store, "run-1-bbbb", OLD);
    age(store, "run-2-aaaa", OLD);

    store.prune(5, 1);

    expect(store.list().map((run) => run.runId)).toEqual(["run-2-aaaa"]);
  });

  it("never removes a protected run", () => {
    const store = makeStore();
    store.write(manifest("run-1-bbbb", 1, "chat-b"));
    store.write(manifest("run-2-aaaa", 2, "chat-a"));
    age(store, "run-1-bbbb", OLD);
    age(store, "run-2-aaaa", OLD);

    store.prune(5, 1, new Set(["run-1-bbbb"]));

    expect(store.list().map((run) => run.runId)).toContain("run-1-bbbb");
  });

  it("sweeps idle run dirs with an unreadable manifest, sparing fresh ones and non-run dirs", () => {
    const store = makeStore();
    const root = store.checkpointsDir;
    store.write(manifest("run-9-cccc", 9, "chat-a"));
    for (const name of ["run-1-torn", "run-2-fresh", ".ghost"]) {
      mkdirSync(path.join(root, name), { recursive: true });
    }
    writeFileSync(path.join(root, "run-1-torn", "manifest.json"), '{"runId": "run-1-torn", "fi');
    writeFileSync(path.join(root, "run-2-fresh", "manifest.json"), '{"runId": "run-2-fre');
    age(store, "run-1-torn", OLD);

    store.prune(5);

    expect(existsSync(path.join(root, "run-1-torn"))).toBe(false);
    expect(existsSync(path.join(root, "run-2-fresh"))).toBe(true);
    expect(existsSync(path.join(root, ".ghost"))).toBe(true);
    expect(store.read("run-9-cccc")).not.toBeNull();
  });
});
