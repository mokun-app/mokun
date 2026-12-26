import { mkdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { copyArtifactUnit } from "../design/design-unit-copy.js";
import { chatSessionRoot } from "../workspace/chat-session-layout.js";
import { listChatArtifactPreviews } from "./chat-artifact-previews.js";
import { listChatFiles } from "./chat-files.js";

function write(file: string, text: string, mtime?: number): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
  if (mtime) utimesSync(file, mtime, mtime);
}

const PAGE = "<!doctype html><title>Pricing</title>";

/** A design project holding the source page and a second project holding a copy of it. */
function setup() {
  const sourceProject = makeTempDirSync("lineage-facts-source-");
  const copyProject = makeTempDirSync("lineage-facts-copy-");
  const sourceRoot = chatSessionRoot(sourceProject, "chat-a");
  const copyRoot = chatSessionRoot(copyProject, "chat-b");
  const sourcePage = path.join(sourceRoot, "artifacts", "pricing", "index.html");
  write(sourcePage, PAGE, 1_700_000_000);
  copyArtifactUnit(sourceRoot, "artifacts/pricing", path.join(copyRoot, "artifacts", "pricing"), {
    source: {
      kind: "design",
      projectId: "design-a",
      sessionId: "chat-a",
      ref: "artifacts/pricing"
    },
    target: { kind: "design", projectId: "design-b", sessionId: "chat-b", ref: "artifacts/pricing" }
  });
  return { sourceProject, copyProject, sourceRoot, copyRoot, sourcePage };
}

const pagesOf = (project: string, sessionId: string) =>
  listChatArtifactPreviews(project, sessionId).units.flatMap((unit) => unit.pages);

describe("lineage facts on the listings", () => {
  // Workers share the run's HOME: this file's copies index lives in its own.
  beforeEach(() => {
    vi.stubEnv("HOME", makeTempDirSync("lineage-facts-home-"));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("says nothing while source and copy match their recorded versions", () => {
    const { sourceProject, copyProject } = setup();
    expect(pagesOf(copyProject, "chat-b")[0]?.lineageFacts).toBeUndefined();
    expect(pagesOf(sourceProject, "chat-a")[0]?.lineageFacts).toBeUndefined();
  });

  it("marks a copy whose source changed, with the source's newest file time", () => {
    const { copyProject, sourcePage } = setup();
    const later = Date.now() / 1000 + 120;
    write(sourcePage, `${PAGE}<h1>New</h1>`, later);

    const facts = pagesOf(copyProject, "chat-b")[0]?.lineageFacts;

    expect(facts?.sourceNewer?.modifiedAt).toBeGreaterThan(1_700_000_000_000);
    expect(facts?.sourceGone).toBeUndefined();
  });

  it("marks the source page with the copies that changed since they were taken", () => {
    const { sourceProject, copyRoot } = setup();
    write(path.join(copyRoot, "artifacts", "pricing", "index.html"), `${PAGE}<p>edited</p>`);

    const facts = pagesOf(sourceProject, "chat-a")[0]?.lineageFacts;

    expect(facts?.copiesNewer).toHaveLength(1);
    expect(facts?.copiesNewer?.[0]?.target).toMatchObject({
      kind: "design",
      projectId: "design-b"
    });
  });

  it("names the code folder of a changed copy that keeps no path of its own", () => {
    const { sourceProject, sourceRoot } = setup();
    const code = makeTempDirSync("lineage-facts-code-");
    const ref = ".mokun/design-handoff/x/pages/pricing";
    const dest = path.join(code, ...ref.split("/"));
    copyArtifactUnit(sourceRoot, "artifacts/pricing", dest, {
      source: { kind: "design", projectId: "design-a", ref: "artifacts/pricing" },
      target: { kind: "code", path: code, ref }
    });
    write(path.join(dest, "index.html"), `${PAGE}<p>built</p>`);

    const facts = pagesOf(sourceProject, "chat-a")[0]?.lineageFacts;

    expect(facts?.copiesNewer?.map((copy) => copy.target)).toEqual([
      { kind: "code", path: code, ref }
    ]);
  });

  it("flags a copy whose source is gone", () => {
    const { copyProject, sourceRoot } = setup();
    rmSync(path.join(sourceRoot, "artifacts", "pricing"), { recursive: true });

    expect(pagesOf(copyProject, "chat-b")[0]?.lineageFacts).toEqual({ sourceGone: true });
  });

  it("decorates the chat file listing the same way", () => {
    const { copyProject, sourcePage } = setup();
    write(sourcePage, `${PAGE}<h1>New</h1>`, Date.now() / 1000 + 120);

    const entry = listChatFiles(copyProject, "chat-b").entries.find((file) =>
      file.path.endsWith("index.html")
    );

    expect(entry?.lineageFacts?.sourceNewer).toBeDefined();
  });

  it("finds the source of a copy taken before the index through its own project", () => {
    const project = makeTempDirSync("lineage-facts-legacy-");
    const sourceRoot = chatSessionRoot(project, "chat-a");
    write(path.join(sourceRoot, "artifacts", "x", "index.html"), PAGE, 1_700_000_000);
    // Taken in another HOME: this HOME's index has no record of it.
    vi.stubEnv("HOME", makeTempDirSync("lineage-facts-elsewhere-"));
    const library = path.join(project, "library", "x");
    copyArtifactUnit(sourceRoot, "artifacts/x", library, {
      source: { kind: "chat", sessionId: "chat-a", ref: "artifacts/x" },
      target: { kind: "library", ref: "library/x" }
    });
    vi.stubEnv("HOME", makeTempDirSync("lineage-facts-empty-"));
    write(
      path.join(sourceRoot, "artifacts", "x", "index.html"),
      `${PAGE}!`,
      Date.now() / 1000 + 120
    );

    const entry = listChatFiles(project, "chat-a").entries.find((file) => file.area === "library");

    expect(entry?.lineageFacts?.sourceNewer).toBeDefined();
  });
});
