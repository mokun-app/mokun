import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { copyArtifactUnit } from "./design-unit-copy.js";
import { readBasePage, writeBasePage } from "./design-unit-base.js";

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

const lineage = {
  source: { kind: "chat" as const, sessionId: "sess-a", ref: "artifacts/x" },
  target: { kind: "design" as const, projectId: "design-1", ref: "artifacts/x" }
};

describe("base snapshot of a copied unit", () => {
  it("keeps each HTML page as it was at copy time, not the other files", () => {
    const source = makeTempDirSync("unit-base-source-");
    write(path.join(source, "artifacts", "x", "index.html"), "<h1>One</h1>");
    write(path.join(source, "artifacts", "x", "sub", "two.html"), "<p>Two</p>");
    write(path.join(source, "artifacts", "x", "style.css"), "p{}");
    const dest = path.join(makeTempDirSync("unit-base-dest-"), "artifacts", "x");

    copyArtifactUnit(source, "artifacts/x", dest, lineage);
    write(path.join(source, "artifacts", "x", "index.html"), "<h1>Changed</h1>");

    expect(readBasePage(dest, "index.html")).toBe("<h1>One</h1>");
    expect(readBasePage(dest, "sub/two.html")).toBe("<p>Two</p>");
    expect(readBasePage(dest, "style.css")).toBeNull();
  });

  it("snapshots a loose page under its own name", () => {
    const source = makeTempDirSync("unit-base-loose-");
    write(path.join(source, "artifacts", "flyer.html"), "<p>Flyer</p>");
    const dest = path.join(makeTempDirSync("unit-base-dest-"), "artifacts", "flyer");

    copyArtifactUnit(source, "artifacts/flyer.html", dest, {
      ...lineage,
      source: { ...lineage.source, ref: "artifacts/flyer.html" }
    });

    expect(readBasePage(dest, "flyer.html")).toBe("<p>Flyer</p>");
  });

  it("keeps no base for a copy that goes to code", () => {
    const source = makeTempDirSync("unit-base-code-");
    write(path.join(source, "artifacts", "x", "index.html"), "<p>One</p>");
    const dest = path.join(makeTempDirSync("unit-base-code-dest-"), "x");

    copyArtifactUnit(source, "artifacts/x", dest, {
      ...lineage,
      target: { kind: "code" as const, ref: "x", path: "/work/app" }
    });

    expect(readBasePage(dest, "index.html")).toBeNull();
  });

  it("answers null without a base and refuses a path that leaves the copy", () => {
    const dest = makeTempDirSync("unit-base-none-");
    expect(readBasePage(dest, "index.html")).toBeNull();
    writeBasePage(dest, "../escape.html", "x");
    expect(readBasePage(dest, "../escape.html")).toBeNull();
  });

  it("replaces a base when a take-over refreshes it", () => {
    const dest = makeTempDirSync("unit-base-refresh-");
    writeBasePage(dest, "index.html", "old");
    writeBasePage(dest, "index.html", "new");
    expect(readBasePage(dest, "index.html")).toBe("new");
  });
});
