import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { copyArtifactUnit, writeUnitLineage } from "../../design/design-unit-copy.js";
import {
  lineageCovering,
  normalizeLineageSource,
  readEntryLineages,
  readLineage,
  writeLineage,
  type Lineage
} from "./artifact-lineage.js";
import { listChatArtifactPreviews } from "../../chat/chat-artifact-previews.js";
import { listChatFiles, listProjectArtifacts } from "../../chat/chat-files.js";
import { chatSessionRoot } from "../../workspace/chat-session-layout.js";

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

const BASE = { hash: "b".repeat(64), modifiedAt: 42 };

describe("normalizeLineageSource", () => {
  it("reads a record without a kind as a chat source and drops what names nothing", () => {
    expect(
      normalizeLineageSource({ projectId: "p", sessionId: "sess-a", ref: "artifacts/x" })
    ).toEqual({ kind: "chat", projectId: "p", sessionId: "sess-a", ref: "artifacts/x" });
    expect(normalizeLineageSource({ kind: "chat", projectId: "p", sessionId: "../x" })).toBeNull();
    expect(normalizeLineageSource({ kind: "workspace", path: "relative/dir" })).toBeNull();
    expect(normalizeLineageSource({ kind: "design", title: "No id" })).toBeNull();
    expect(normalizeLineageSource({ kind: "ftp", projectId: "p" })).toBeNull();
    expect(normalizeLineageSource("p")).toBeNull();
  });
});

describe("readLineage", () => {
  it("round-trips a record and refuses a damaged one", () => {
    const dir = makeTempDirSync("lineage-roundtrip-");
    const lineage: Lineage = {
      source: { kind: "design", projectId: "fern-1", title: "Wild Fern", folderName: "Brand" },
      base: BASE,
      target: { kind: "library", projectId: "shop-1", ref: "library/Wild Fern" },
      at: "2026-02-03T04:05:06.000Z"
    };
    writeLineage(dir, lineage);
    expect(readLineage(dir)).toEqual(lineage);

    write(path.join(dir, ".mokun", "lineage.json"), "{ not json");
    expect(readLineage(dir)).toBeNull();
    write(path.join(dir, ".mokun", "lineage.json"), JSON.stringify({ source: { kind: "chat" } }));
    expect(readLineage(dir)).toBeNull();
  });

  it("keeps a copy in code free of chat ids and paths, and still reads a record that has them", () => {
    const dir = makeTempDirSync("lineage-code-");
    const full: Lineage = {
      source: { kind: "design", projectId: "fern-1", sessionId: "sess-a", ref: "artifacts/x" },
      base: BASE,
      target: { kind: "code", path: "/home/demo/app", ref: ".mokun/design-handoff/f/pages/x" },
      at: "2026-02-03T04:05:06.000Z"
    };
    write(path.join(dir, ".mokun", "lineage.json"), JSON.stringify(full));
    expect(readLineage(dir)).toEqual(full);

    writeLineage(dir, full);
    expect(readLineage(dir)).toEqual({
      source: { kind: "design", projectId: "fern-1", ref: "artifacts/x" },
      base: BASE,
      target: { kind: "code", ref: ".mokun/design-handoff/f/pages/x" },
      at: full.at
    });
  });

  it("reads an earlier build's promoted.json as a lineage", () => {
    const dir = path.join(makeTempDirSync("lineage-legacy-"), "Pitch");
    write(
      path.join(dir, ".mokun", "promoted.json"),
      JSON.stringify({
        kind: "chat",
        sessionId: "sess-a",
        source: "artifacts/pitch",
        promotedAt: "2026-01-01T00:00:00.000Z"
      })
    );
    expect(readLineage(dir)).toEqual({
      source: { kind: "chat", sessionId: "sess-a", ref: "artifacts/pitch" },
      target: { kind: "library", ref: "library/Pitch" },
      at: "2026-01-01T00:00:00.000Z"
    });

    const handed = path.join(makeTempDirSync("lineage-legacy-"), "Fern");
    write(
      path.join(handed, ".mokun", "promoted.json"),
      JSON.stringify({
        kind: "design",
        designProjectId: "fern-1",
        designName: "Wild Fern",
        folderName: "Brand",
        handedOffAt: "2026-01-02T00:00:00.000Z",
        pages: ["a"]
      })
    );
    expect(readLineage(handed)?.source).toEqual({
      kind: "design",
      projectId: "fern-1",
      title: "Wild Fern",
      folderName: "Brand"
    });
  });
});

describe("lineageCovering", () => {
  const unit = (ref: string): Lineage => ({
    source: { kind: "design", projectId: "fern-1", title: "Wild Fern", ref },
    base: BASE,
    target: { kind: "library", ref: `library/Fern/${ref}` },
    at: "2026-01-02T00:00:00.000Z"
  });

  it("picks the deepest covered root and falls back to the source alone", () => {
    const lineages = [
      { root: "pages/a", lineage: unit("a") },
      { root: "pages/b", lineage: unit("b") }
    ];
    expect(lineageCovering(lineages, "pages/b/index.html", "library/Fern")?.source.ref).toBe("b");
    expect(lineageCovering(lineages, "pages/ab/index.html", "library/Fern")?.base).toBeUndefined();
    const outside = lineageCovering(lineages, "DESIGN.md", "library/Fern");
    expect(outside).toMatchObject({
      source: { kind: "design", projectId: "fern-1" },
      target: { ref: "library/Fern" }
    });
    expect(outside?.base).toBeUndefined();
    expect(lineageCovering([], "DESIGN.md", "library/Fern")).toBeNull();
  });
});

describe("listings carry the lineage", () => {
  it("lists a copy's lineage and the derived fields, and the source is flagged promoted", () => {
    const root = makeTempDirSync("lineage-promote-");
    write(
      path.join(chatSessionRoot(root, "sess-a"), "artifacts", "dash", "dash.html"),
      "<h1>D</h1>"
    );

    copyArtifactUnit(
      chatSessionRoot(root, "sess-a"),
      "artifacts/dash",
      path.join(root, "library", "dash"),
      {
        source: { kind: "chat", sessionId: "sess-a", ref: "artifacts/dash" },
        target: { kind: "library", ref: "library/dash" }
      }
    );

    const entries = listChatFiles(root, "sess-a").entries;
    const copy = entries.find((entry) => entry.area === "library");
    expect(copy).toMatchObject({
      sourceSessionId: "sess-a",
      lineage: { source: { kind: "chat", sessionId: "sess-a", ref: "artifacts/dash" } }
    });
    expect(copy?.lineage?.base?.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(copy?.lineage?.target).toEqual({ kind: "library", ref: "library/dash" });
    expect(entries.find((entry) => entry.path === "artifacts/dash/dash.html")?.promoted).toBe(true);
    const catalog = listProjectArtifacts([{ projectId: "p1", projectRoot: root }]).entries;
    expect(catalog.find((entry) => entry.area === "library")).toMatchObject({
      sessionId: "sess-a",
      lineage: { source: { kind: "chat" } }
    });
  });

  it("lists the lineage of a copied folder on its files and its previews", () => {
    const root = makeTempDirSync("lineage-design-");
    const unitDir = path.join(chatSessionRoot(root, "sess-d"), "artifacts", "landing");
    write(path.join(unitDir, "index.html"), "<title>Landing</title>");
    write(path.join(unitDir, "hero.css"), "h1{}");
    const source = makeTempDirSync("lineage-source-");
    write(path.join(chatSessionRoot(source, "sess-a"), "artifacts", "landing", "index.html"), "x");
    writeUnitLineage(chatSessionRoot(source, "sess-a"), "artifacts/landing", unitDir, {
      source: { kind: "chat", projectId: "chat-1", sessionId: "sess-a", ref: "artifacts/landing" },
      target: {
        kind: "design",
        projectId: "design-1",
        sessionId: "sess-d",
        ref: "artifacts/landing"
      }
    });

    const files = listChatFiles(root, "sess-d").entries;
    expect(files.map((entry) => entry.path).sort()).toEqual([
      "artifacts/landing/hero.css",
      "artifacts/landing/index.html"
    ]);
    for (const entry of files) {
      expect(entry.lineage?.source).toMatchObject({ kind: "chat", sessionId: "sess-a" });
    }
    const pages = listChatArtifactPreviews(root, "sess-d").units[0]?.pages ?? [];
    expect(pages[0]?.lineage).toMatchObject({
      source: { kind: "chat", projectId: "chat-1" },
      target: { kind: "design", sessionId: "sess-d" }
    });
  });

  it("keeps a page that is no copy free of lineage", () => {
    const root = makeTempDirSync("lineage-none-");
    write(path.join(chatSessionRoot(root, "sess-a"), "artifacts", "x", "x.html"), "<h1>x</h1>");
    expect(listChatFiles(root, "sess-a").entries[0]?.lineage).toBeUndefined();
    expect(readEntryLineages(path.join(root, "library", "none"))).toEqual([]);
  });
});
