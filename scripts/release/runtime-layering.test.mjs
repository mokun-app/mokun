import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";

import {
  ENTRY_FOLDER,
  RUNTIME_LAYERS,
  folderOf,
  layerOf,
  mutualFolderPairs,
  runtimeImportEdges,
  upwardEdges
} from "./runtime-layering.mjs";

function writeTree(files) {
  const dir = makeTempDirSync("runtime-layering-");
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), text);
  }
  return dir;
}

describe("runtime layering", () => {
  it("lists every folder in exactly one layer", () => {
    const folders = RUNTIME_LAYERS.flatMap((layer) => layer.folders);
    expect(new Set(folders).size).toBe(folders.length);
    expect(layerOf("utils")).toBeLessThan(layerOf("tools"));
    expect(layerOf("tools")).toBeLessThan(layerOf("agent"));
    expect(layerOf("agent")).toBeLessThan(layerOf("ipc"));
    expect(layerOf("no-such-folder")).toBeUndefined();
  });

  it("names the top-level folder of a path, and the entry folder for root files", () => {
    expect(folderOf("tools/web/a.ts")).toBe("tools");
    expect(folderOf("tools/definitions/a.ts")).toBe("tools/definitions");
    expect(layerOf("tools/definitions")).toBe(layerOf("tools"));
    expect(folderOf("agent/airlock/a.ts")).toBe("agent/airlock");
    expect(folderOf("agent/airlock.ts")).toBe("agent");
    expect(folderOf("agent/turn/a.ts")).toBe("agent");
    expect(folderOf("agent/orchestrator/phases/a.ts")).toBe("agent/orchestrator");
    expect(layerOf("agent")).toBeLessThan(layerOf("agent/orchestrator"));
    expect(layerOf("agent/orchestrator")).toBeLessThan(layerOf("agent/controller"));
    expect(layerOf("agent/airlock")).toBe(layerOf("tools"));
    expect(folderOf("embeddings/calibration/rows.ts")).toBe("embeddings/calibration");
    expect(layerOf("embeddings/calibration")).toBe(layerOf("agent"));
    expect(folderOf("index.ts")).toBe(ENTRY_FOLDER);
  });

  it("reads value, type-only, inline type and deferred imports and skips tests and packages", () => {
    const dir = writeTree({
      "utils/a.ts": [
        'import { b } from "../tools/b.js";',
        'import type { C } from "../agent/c.js";',
        'import fs from "node:fs";',
        'export const lazy = () => import("../agent/sub/index.js");',
        'export type E = import("../ipc/e.js").E;'
      ].join("\n"),
      "utils/a.test.ts": 'import { x } from "../ipc/x.js";',
      "tools/b.ts": "export const b = 1;",
      "agent/c.ts": "export type C = number;",
      "agent/sub/index.ts": "export const d = 1;",
      "ipc/x.ts": "export const x = 1;",
      "ipc/e.ts": "export type E = number;"
    });
    expect(runtimeImportEdges(dir).edges).toEqual([
      { from: "utils/a.ts", to: "tools/b.ts", kind: "value" },
      { from: "utils/a.ts", to: "agent/c.ts", kind: "type" },
      { from: "utils/a.ts", to: "agent/sub/index.ts", kind: "value" },
      { from: "utils/a.ts", to: "ipc/e.ts", kind: "type" }
    ]);
  });

  it("keeps only imports into a higher layer and lists a pair once", () => {
    const result = upwardEdges([
      { from: "utils/a.ts", to: "tools/b.ts", kind: "value" },
      { from: "utils/a.ts", to: "tools/b.ts", kind: "type" },
      { from: "utils/a.ts", to: "agent/c.ts", kind: "type" },
      { from: "agent/c.ts", to: "utils/a.ts", kind: "value" },
      { from: "tools/b.ts", to: "chat/d.ts", kind: "value" },
      { from: "index.ts", to: "agent/c.ts", kind: "value" },
      { from: "agent/c.ts", to: "newcomer/e.ts", kind: "value" }
    ]);
    expect(result).toEqual({
      value: ["utils/a.ts -> tools/b.ts"],
      type: ["utils/a.ts -> agent/c.ts"],
      mutual: [],
      unlayered: ["newcomer"]
    });
  });

  it("names folder pairs of one layer that import each other by value", () => {
    expect(
      mutualFolderPairs([
        { from: "tools/b.ts", to: "chat/d.ts", kind: "value" },
        { from: "chat/d.ts", to: "tools/b.ts", kind: "value" },
        { from: "skills/s.ts", to: "tools/b.ts", kind: "value" },
        { from: "tools/b.ts", to: "skills/s.ts", kind: "type" },
        { from: "agent/c.ts", to: "tools/b.ts", kind: "value" },
        { from: "tools/b.ts", to: "agent/c.ts", kind: "value" },
        { from: "tools/b.ts", to: "tools/definitions/x.ts", kind: "value" }
      ])
    ).toEqual(["chat <-> tools"]);
  });
});
