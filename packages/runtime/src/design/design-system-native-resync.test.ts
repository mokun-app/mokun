import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { codeAndNativeComponentFiles } from "./design-system-code-and-native.js";
import { codeComponentHashes, resyncCodeComponents } from "./design-system-code-resync.js";
import { readComponentIndex } from "./design-system-components.js";
import { writeLumenApp } from "./fixtures/lumen-app/build.js";

/** A repo and a design-system folder holding its components, as an import writes them. */
async function setup() {
  const root = makeTempDirSync("mokun-native-resync-source-");
  writeLumenApp(root);
  const systemDir = path.join(makeTempDirSync("mokun-native-resync-design-"), "design-system");
  const imported = await codeAndNativeComponentFiles({ root, toolchain: null });
  for (const [rel, bytes] of imported!.files) {
    const file = path.join(systemDir, ...rel.split("/"));
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, bytes);
  }
  return { root, systemDir, hashes: codeComponentHashes(systemDir, [root]) };
}

const base = { pending: [], limit: 8 };
const read = (...parts: string[]): string => readFileSync(path.join(...parts), "utf8");

describe("resyncCodeComponents on native recreations", () => {
  it("finds nothing changed when the Swift sources are as they were read", async () => {
    const { root, systemDir, hashes } = await setup();
    const result = await resyncCodeComponents({ ...base, systemDir, roots: [root], hashes });
    expect(result).toMatchObject({ changed: [], rebuilt: [], pending: [] });
  });

  it("rebuilds only the recreation whose Swift source changed", async () => {
    const { root, systemDir, hashes } = await setup();
    const badge = path.join(root, "ios", "Lumen", "Components", "Badge.swift");
    const row = read(systemDir, "components", "task-row.html");
    writeFileSync(badge, readFileSync(badge, "utf8").replace("LumenSpace.xs", "LumenSpace.lg"));
    const result = await resyncCodeComponents({ ...base, systemDir, roots: [root], hashes });
    // TaskRow and ToolbarShelf inline Badge, so their recreations are stale too.
    expect(result.changed.sort()).toEqual(["badge", "task-row", "toolbar-shelf"]);
    expect(result.rebuilt.sort()).toEqual(["badge", "task-row", "toolbar-shelf"]);
    expect(read(systemDir, "components", "badge.html")).toContain(
      "padding-block-start: var(--lg, 16px)"
    );
    expect(read(systemDir, "components", "task-row.html")).not.toBe(row);
    expect(
      readComponentIndex(systemDir).find((entry) => entry.id === "primary-button")?.platform
    ).toBe("swiftui");
  });

  it("makes every recreation that reads a token stale when the token's value changes", async () => {
    const { root, systemDir, hashes } = await setup();
    const theme = path.join(root, "ios", "Lumen", "Theme", "LumenTheme.swift");
    writeFileSync(
      theme,
      readFileSync(theme, "utf8").replace(
        "static let row: CGFloat = 10",
        "static let row: CGFloat = 14"
      )
    );
    const result = await resyncCodeComponents({ ...base, systemDir, roots: [root], hashes });
    expect(result.changed).toContain("primary-button");
    expect(result.rebuilt).toContain("primary-button");
    // The web client still says 10: the token no longer matches it and takes its native name.
    expect(read(systemDir, "components", "primary-button.html")).toMatch(
      /var\(--lumen-radius-row,\s+14px\)/
    );
    const entry = readComponentIndex(systemDir).find(
      (candidate) => candidate.id === "primary-button"
    )!;
    expect(entry.tokens?.find((token) => token.declared === "LumenRadius.row")?.value).toBe("14px");
  });
});
