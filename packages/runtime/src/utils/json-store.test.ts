import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";

import { capLog, readJsonStore, writeJsonStore } from "./json-store.js";

interface Doc {
  schemaVersion: number;
  value: string;
}

let dir: string;
let path: string;
const silent = () => {};

beforeEach(() => {
  dir = makeTempDirSync("mokun-jsonstore-");
  path = join(dir, "store.json");
});

const defaults = (): Doc => ({ schemaVersion: 2, value: "fresh" });

describe("json-store", () => {
  it("returns defaults when the file is absent", () => {
    const { doc, source } = readJsonStore({ path, schemaVersion: 2, defaults, onWarn: silent });
    expect(source).toBe("defaulted");
    expect(doc.value).toBe("fresh");
  });

  it("round-trips a document atomically", () => {
    writeJsonStore<Doc>(path, 2, { schemaVersion: 2, value: "saved" });
    const { doc, source } = readJsonStore({ path, schemaVersion: 2, defaults, onWarn: silent });
    expect(source).toBe("loaded");
    expect(doc.value).toBe("saved");
  });

  it("quarantines an unparseable file and re-initializes", () => {
    writeFileSync(path, "{ not json ", "utf8");
    const { doc, source } = readJsonStore({ path, schemaVersion: 2, defaults, onWarn: silent });
    expect(source).toBe("quarantined");
    expect(doc.value).toBe("fresh");
    const quarantined = readdirSync(dir).filter((f) => f.includes(".corrupt-"));
    expect(quarantined).toHaveLength(1);
  });

  it("migrates an older schema version", () => {
    writeFileSync(path, JSON.stringify({ schemaVersion: 1, old: "legacy" }), "utf8");
    const { doc, source } = readJsonStore<Doc>({
      path,
      schemaVersion: 2,
      defaults,
      migrate: (raw) => ({ schemaVersion: 2, value: `migrated:${(raw as { old: string }).old}` }),
      onWarn: silent
    });
    expect(source).toBe("migrated");
    expect(doc.value).toBe("migrated:legacy");
    expect(doc.schemaVersion).toBe(2);
  });

  it("reads a newer schema version read-only without clobbering it", () => {
    writeFileSync(path, JSON.stringify({ schemaVersion: 9, value: "future" }), "utf8");
    const { source } = readJsonStore({ path, schemaVersion: 2, defaults, onWarn: silent });
    expect(source).toBe("downgraded");
    // The on-disk file is untouched by a read.
    expect(JSON.parse(readFileSync(path, "utf8")).schemaVersion).toBe(9);
  });

  it("caps append-only logs to the most recent entries", () => {
    expect(capLog([1, 2, 3, 4, 5], 3)).toEqual([3, 4, 5]);
    expect(capLog([1, 2], 5)).toEqual([1, 2]);
    expect(capLog([1, 2], 0)).toEqual([]);
  });
});
