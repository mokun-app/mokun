import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { copyArtifactUnit } from "../design/design-unit-copy.js";
import { mokunConfigDir } from "../tools/document/config-dir.js";
import { COPIES_INDEX_FILE, loadCopiesIndex, recordCopy } from "./artifact-copies-index.js";

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

const lineage = {
  source: { kind: "chat" as const, sessionId: "sess-a", ref: "artifacts/x" },
  target: { kind: "design" as const, projectId: "design-1", ref: "artifacts/x" }
};

describe("copies index", () => {
  // Workers share the run's HOME: this file's index lives in its own.
  beforeEach(() => {
    vi.stubEnv("HOME", makeTempDirSync("copies-index-home-"));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("is appended by a copy and finds it by source unit and by copy root", () => {
    const source = makeTempDirSync("copies-index-source-");
    write(path.join(source, "artifacts", "x", "index.html"), "<title>X</title>");
    const dest = path.join(makeTempDirSync("copies-index-dest-"), "artifacts", "x");

    copyArtifactUnit(source, "artifacts/x", dest, lineage);

    const index = loadCopiesIndex();
    const [record] = index.ofSource(path.resolve(source), "artifacts/x");
    expect(record).toMatchObject({ copyRoot: path.resolve(dest), unit: "artifacts/x" });
    expect(record?.copyHash).toMatch(/^[0-9a-f]{64}$/);
    expect(index.ofCopy(path.resolve(dest))).toEqual(record);
    // The source is never written into.
    expect(existsSync(path.join(source, "artifacts", "x", ".mokun"))).toBe(false);
  });

  it("keeps one record per copy root and a staged copy under its final root", () => {
    const source = makeTempDirSync("copies-index-restage-");
    write(path.join(source, "artifacts", "x", "index.html"), "one");
    const staging = path.join(makeTempDirSync("copies-index-stage-"), ".staging");
    const finalRoot = path.join(makeTempDirSync("copies-index-final-"), "library", "x");

    copyArtifactUnit(source, "artifacts/x", staging, { ...lineage, finalRoot });
    copyArtifactUnit(source, "artifacts/x", staging, { ...lineage, finalRoot });

    const records = loadCopiesIndex().ofSource(path.resolve(source), "artifacts/x");
    expect(records.map((entry) => entry.copyRoot)).toEqual([path.resolve(finalRoot)]);
  });

  it("drops the record of a copy that is gone", () => {
    const source = makeTempDirSync("copies-index-prune-");
    write(path.join(source, "artifacts", "x", "index.html"), "one");
    const dest = path.join(makeTempDirSync("copies-index-gone-"), "artifacts", "x");
    copyArtifactUnit(source, "artifacts/x", dest, lineage);
    // Past the staging grace the lineage file is the proof the copy exists.
    const file = path.join(mokunConfigDir(), COPIES_INDEX_FILE);
    const stored = JSON.parse(readFileSync(file, "utf8")) as { copies: Array<{ at: string }> };
    for (const copy of stored.copies) copy.at = "2020-01-01T00:00:00.000Z";
    writeFileSync(file, JSON.stringify(stored));

    rmSync(dest, { recursive: true, force: true });

    expect(loadCopiesIndex().ofSource(path.resolve(source), "artifacts/x")).toEqual([]);
    expect(readFileSync(file, "utf8")).not.toContain(path.resolve(dest));
  });

  it("ignores a damaged file and records on top of it", () => {
    write(path.join(mokunConfigDir(), COPIES_INDEX_FILE), "{ not json");
    expect(loadCopiesIndex().ofCopy("/nowhere")).toBeUndefined();
    recordCopy({
      copyRoot: "/copy",
      sourceRoot: "/source",
      unit: "artifacts/y",
      copyHash: "a".repeat(64),
      at: new Date().toISOString()
    });
    expect(loadCopiesIndex().ofCopy("/copy")?.unit).toBe("artifacts/y");
  });
});
