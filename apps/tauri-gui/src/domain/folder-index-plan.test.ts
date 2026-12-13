import { afterEach, describe, expect, it, vi } from "vitest";

import { FOLDER_INDEX_PLAN_WIRE } from "../test/fixtures/folder-index.js";
import {
  FOLDER_INDEX_PLAN_TIMEOUT_MS,
  loadFolderIndexPlan,
  presentFolderIndexPlan,
  readFolderIndexPlan,
  type FolderIndexPlan
} from "./folder-index-plan.js";

afterEach(() => {
  vi.useRealTimers();
});

describe("readFolderIndexPlan", () => {
  it("reads the wire plan", () => {
    expect(readFolderIndexPlan(FOLDER_INDEX_PLAN_WIRE)).toEqual(FOLDER_INDEX_PLAN_WIRE);
  });

  it("defaults missing fields and drops negative or non-finite numbers", () => {
    expect(readFolderIndexPlan({ files: 3, sizeBytes: -1, estimatedSeconds: Number.NaN })).toEqual({
      path: "",
      files: 3,
      sizeBytes: 0,
      truncated: false,
      maxFiles: 0,
      cloudOnlyFiles: 0,
      cloudOnlyBytes: 0,
      cloudFolder: false,
      estimatedSeconds: null,
      estimatedIndexBytes: 0,
      alreadyIndexedFiles: 0
    });
  });

  it("answers null for an error result and for garbage", () => {
    expect(readFolderIndexPlan({ error: "path is not a folder" })).toBeNull();
    expect(readFolderIndexPlan(null)).toBeNull();
    expect(readFolderIndexPlan("plan")).toBeNull();
    expect(readFolderIndexPlan({ sizeBytes: 5 })).toBeNull();
  });
});

describe("loadFolderIndexPlan (fail open)", () => {
  it("returns the plan when it arrives in time", async () => {
    const plan = await loadFolderIndexPlan(() => Promise.resolve(FOLDER_INDEX_PLAN_WIRE));
    expect(plan?.files).toBe(1638);
  });

  it("returns null when the call rejects or answers an error", async () => {
    expect(await loadFolderIndexPlan(() => Promise.reject(new Error("offline")))).toBeNull();
    expect(await loadFolderIndexPlan(() => Promise.resolve({ error: "nope" }))).toBeNull();
  });

  it("gives up after the timeout instead of blocking the add", async () => {
    vi.useFakeTimers();
    const pending = loadFolderIndexPlan(() => new Promise(() => {}));
    await vi.advanceTimersByTimeAsync(FOLDER_INDEX_PLAN_TIMEOUT_MS);
    expect(await pending).toBeNull();
  });
});

describe("presentFolderIndexPlan", () => {
  const plan = (overrides: Partial<FolderIndexPlan> = {}): FolderIndexPlan => ({
    ...readFolderIndexPlan(FOLDER_INDEX_PLAN_WIRE)!,
    ...overrides
  });

  it("lists files, size, time and index size and warns about cloud-only files", () => {
    const view = presentFolderIndexPlan({ phase: "ready", plan: plan() }, "Kunden");
    expect(view.title).toBe("Index “Kunden”?");
    expect(view.facts).toEqual([
      "1,638 files · 2.4 GB",
      "Estimated time: 25 min",
      "Estimated index size: 180 MB"
    ]);
    // Cloud-only files make the general cloud-folder hint redundant.
    expect(view.notes).toEqual(["212 files are only in the cloud and are not downloaded."]);
    expect(view.confirmLabel).toBe("Add and index");
  });

  it("falls back to the general hint for a cloud folder whose files are all local", () => {
    const view = presentFolderIndexPlan(
      { phase: "ready", plan: plan({ cloudOnlyFiles: 0, cloudOnlyBytes: 0 }) },
      "Kunden"
    );
    expect(view.notes).toEqual([
      "This folder is synced from the cloud. Only files already on this device are indexed."
    ]);
  });

  it("names the cap and the rows that are already indexed", () => {
    const view = presentFolderIndexPlan(
      {
        phase: "ready",
        plan: plan({
          cloudFolder: false,
          cloudOnlyFiles: 1,
          truncated: true,
          maxFiles: 5000,
          alreadyIndexedFiles: 40
        })
      },
      "Kunden"
    );
    expect(view.notes).toEqual([
      "1 file is only in the cloud and is not downloaded.",
      "Only the first 5,000 files are indexed.",
      "40 files are already in the index."
    ]);
  });

  it("leaves out what the runtime could not estimate", () => {
    const view = presentFolderIndexPlan(
      {
        phase: "ready",
        plan: plan({
          estimatedSeconds: null,
          estimatedIndexBytes: 0,
          cloudFolder: false,
          cloudOnlyFiles: 0
        })
      },
      "Kunden"
    );
    expect(view.facts).toEqual(["1,638 files · 2.4 GB"]);
    expect(view.notes).toEqual([]);
    expect(
      presentFolderIndexPlan({ phase: "ready", plan: plan({ files: 0 }) }, "Leer").facts
    ).toEqual(["No files to index were found yet."]);
  });

  it("shows a state line, not numbers, while measuring or when the plan failed", () => {
    expect(presentFolderIndexPlan({ phase: "loading" }, "Kunden").facts).toEqual([
      "Measuring the folder…"
    ]);
    const failed = presentFolderIndexPlan({ phase: "unavailable" }, "Kunden");
    expect(failed.facts[0]).toMatch(/could not be measured/);
    expect(failed.notes).toEqual([]);
    expect(failed.confirmLabel).toBe("Add and index");
  });
});
