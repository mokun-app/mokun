import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { copyArtifactUnit } from "../design/design-unit-copy.js";
import { readLineage } from "../tools/artifact/artifact-lineage.js";
import { findLibraryCopyPairs, mergeLibraryCopyPair } from "./chat-keep-reconcile.js";
import { readKeptMoves } from "../workspace/chat-kept.js";
import { chatProjectLibraryRoot, chatSessionRoot } from "../workspace/chat-session-layout.js";
import { resolveChatFileRef } from "./chat-files.js";

function write(file: string, content = "x"): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function project() {
  const root = makeTempDirSync("mokun-reconcile-loose-");
  return {
    root,
    session: chatSessionRoot(root, "sess-a"),
    library: chatProjectLibraryRoot(root)
  };
}

/** The copy the old promote made of a loose page: a folder named after it, the page and its assets at their referenced paths. */
function promoteLoose(p: ReturnType<typeof project>, page: string): void {
  const name = path.basename(page).replace(/\.html$/, "");
  copyArtifactUnit(p.session, page, path.join(p.library, name), {
    source: { kind: "chat", sessionId: "sess-a", ref: page },
    target: { kind: "library", ref: `library/${name}` }
  });
}

describe("merging copies of loose pages", () => {
  beforeEach(() => {
    vi.stubEnv("HOME", makeTempDirSync("mokun-reconcile-loose-home-"));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("merges an identical loose page: the chat follows the entry and the page's sidecars move along", () => {
    const p = project();
    write(
      path.join(p.session, "artifacts", "intro.html"),
      '<link rel="stylesheet" href="intro.css">'
    );
    write(path.join(p.session, "artifacts", "intro.css"), "body{}");
    write(path.join(p.session, "artifacts", ".mokun", "intro.html.artifact.json"), "{}");
    write(path.join(p.session, "artifacts", "other.md"), "stays");
    promoteLoose(p, "artifacts/intro.html");

    const pairs = findLibraryCopyPairs(p.root);
    expect(pairs).toMatchObject([
      { unit: "artifacts/intro.html", kind: "file", libraryRef: "library/intro", identical: true }
    ]);
    mergeLibraryCopyPair(p.root, pairs[0]!);

    expect(fs.existsSync(path.join(p.session, "artifacts", "intro.html"))).toBe(false);
    expect(fs.existsSync(path.join(p.session, "artifacts", "intro.css"))).toBe(false);
    expect(fs.existsSync(path.join(p.session, "artifacts", "other.md"))).toBe(true);
    expect(fs.existsSync(path.join(p.library, "intro", ".mokun", "intro.html.artifact.json"))).toBe(
      true
    );
    expect(readLineage(path.join(p.library, "intro"))).toMatchObject({ kept: true });
    expect(readKeptMoves(p.session).map((move) => move.from)).toEqual([
      "artifacts/intro.html",
      "artifacts/intro.css"
    ]);
    expect(resolveChatFileRef(p.root, "sess-a", "artifacts/intro.html")).toMatchObject({
      area: "library",
      ref: "library/intro/intro.html"
    });
    expect(findLibraryCopyPairs(p.root)).toEqual([]);
  });

  it("reports a loose page the chat edited since and leaves both alone", () => {
    const p = project();
    write(path.join(p.session, "artifacts", "intro.html"), "<p>1</p>");
    promoteLoose(p, "artifacts/intro.html");
    write(path.join(p.session, "artifacts", "intro.html"), "<p>2</p>");

    const pairs = findLibraryCopyPairs(p.root);
    expect(pairs).toMatchObject([{ kind: "file", identical: false }]);
    expect(fs.readFileSync(path.join(p.session, "artifacts", "intro.html"), "utf8")).toBe(
      "<p>2</p>"
    );
    expect(fs.readFileSync(path.join(p.library, "intro", "intro.html"), "utf8")).toBe("<p>1</p>");
  });

  it("keeps an asset another page of the chat still needs", () => {
    const p = project();
    const link = '<link rel="stylesheet" href="shared.css">';
    write(path.join(p.session, "artifacts", "a.html"), link);
    write(path.join(p.session, "artifacts", "b.html"), link);
    write(path.join(p.session, "artifacts", "shared.css"), "body{}");
    promoteLoose(p, "artifacts/a.html");

    const pair = findLibraryCopyPairs(p.root)[0]!;
    mergeLibraryCopyPair(p.root, pair);

    expect(fs.existsSync(path.join(p.session, "artifacts", "a.html"))).toBe(false);
    expect(fs.existsSync(path.join(p.session, "artifacts", "b.html"))).toBe(true);
    expect(fs.existsSync(path.join(p.session, "artifacts", "shared.css"))).toBe(true);
    expect(fs.existsSync(path.join(p.library, "a", "shared.css"))).toBe(true);
    expect(readKeptMoves(p.session).map((move) => move.from)).toEqual(["artifacts/a.html"]);
  });
});
