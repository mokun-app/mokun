import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { copyArtifactUnit, unitVersion } from "./design-unit-copy.js";
import { readLineage } from "../tools/artifact/artifact-lineage.js";
import { keepChatArtifact, moveTree } from "./chat-keep.js";
import { removeChatLibraryEntry } from "./library-remove.js";
import { findLibraryCopyPairs, mergeLibraryCopyPair } from "./chat-keep-reconcile.js";
import { keptLocation, readKeptMoves } from "../workspace/chat-kept.js";
import { listChatFiles, listProjectArtifacts, resolveChatFileRef } from "./chat-files.js";
import {
  chatKeptRecordPath,
  chatProjectLibraryRoot,
  chatSessionRoot
} from "../workspace/chat-session-layout.js";
import { removeChatSessionTrees } from "../sessions/project-deletion.js";
import { mokunConfigDir } from "../utils/config-dir.js";

function write(file: string, content = "x"): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function project() {
  const root = makeTempDirSync("mokun-chat-keep-");
  return {
    root,
    session: chatSessionRoot(root, "sess-a"),
    other: chatSessionRoot(root, "sess-b"),
    library: chatProjectLibraryRoot(root)
  };
}

describe("keepChatArtifact", () => {
  // Workers share the run's HOME: the copies index of this file lives in its own.
  beforeEach(() => {
    vi.stubEnv("HOME", makeTempDirSync("mokun-chat-keep-home-"));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("moves a folder unit with its .mokun, drops the merge base and leaves nothing behind", () => {
    const p = project();
    const unit = path.join(p.session, "artifacts", "dash");
    write(path.join(unit, "dash.html"), "<h1>v1</h1>");
    write(path.join(unit, "assets", "logo.svg"), "<svg/>");
    write(path.join(unit, ".mokun", "dash.html.artifact.json"), "{}");
    write(path.join(unit, ".mokun", "base", "dash.html"), "old");

    const kept = keepChatArtifact(p.root, "sess-a", "artifacts/dash/dash.html");

    expect(kept).toMatchObject({
      oldRef: "artifacts/dash/dash.html",
      newRef: "library/dash/dash.html",
      name: "dash"
    });
    expect(fs.existsSync(unit)).toBe(false);
    expect(fs.readFileSync(path.join(p.library, "dash", "dash.html"), "utf8")).toBe("<h1>v1</h1>");
    expect(fs.existsSync(path.join(p.library, "dash", "assets", "logo.svg"))).toBe(true);
    expect(fs.existsSync(path.join(p.library, "dash", ".mokun", "dash.html.artifact.json"))).toBe(
      true
    );
    expect(fs.existsSync(path.join(p.library, "dash", ".mokun", "base"))).toBe(false);
    const lineage = readLineage(path.join(p.library, "dash"));
    expect(lineage).toMatchObject({
      kept: true,
      source: { kind: "chat", sessionId: "sess-a", ref: "artifacts/dash" },
      target: { kind: "library", ref: "library/dash" }
    });
    expect(lineage?.base).toBeUndefined();
    expect(readKeptMoves(p.session)).toMatchObject([
      { from: "artifacts/dash", to: "library/dash", kind: "dir" }
    ]);
  });

  it("keeps the provenance of a unit that was itself a copy as upstream", () => {
    const p = project();
    const origin = makeTempDirSync("mokun-chat-keep-origin-");
    write(path.join(chatSessionRoot(origin, "sess-z"), "artifacts", "landing", "index.html"), "z");
    copyArtifactUnit(
      chatSessionRoot(origin, "sess-z"),
      "artifacts/landing",
      path.join(p.session, "artifacts", "landing"),
      {
        source: {
          kind: "design",
          projectId: "design-1",
          title: "Landing",
          ref: "artifacts/landing"
        },
        target: {
          kind: "design",
          projectId: "design-2",
          sessionId: "sess-a",
          ref: "artifacts/landing"
        }
      }
    );
    expect(fs.existsSync(path.join(p.session, "artifacts", "landing", ".mokun", "base"))).toBe(
      true
    );

    keepChatArtifact(p.root, "sess-a", "artifacts/landing/index.html");

    const lineage = readLineage(path.join(p.library, "landing"));
    expect(lineage?.kept).toBe(true);
    expect(lineage?.upstream).toMatchObject({ kind: "design", projectId: "design-1" });
    expect(lineage?.source).toMatchObject({ kind: "chat", sessionId: "sess-a" });
    expect(lineage?.base).toBeUndefined();
    expect(fs.existsSync(path.join(p.library, "landing", ".mokun", "base"))).toBe(false);
  });

  it("moves a loose page with its assets and sidecars; an asset another page needs is copied", () => {
    const p = project();
    const dir = path.join(p.session, "artifacts");
    write(
      path.join(dir, "home.html"),
      '<link href="site.css"><img src="img/a.png"><a href="b.html">'
    );
    write(path.join(dir, "other.html"), '<link href="site.css"><p>o</p>');
    write(path.join(dir, "site.css"), "h1{}");
    write(path.join(dir, "img", "a.png"), "png");
    write(path.join(dir, ".mokun", "home.html.artifact.json"), "{}");
    write(path.join(dir, ".mokun", "versions", "home.html", "v1.html"), "v1");
    write(path.join(dir, ".mokun", "other.html.artifact.json"), "{}");

    const kept = keepChatArtifact(p.root, "sess-a", "artifacts/home.html");

    expect(kept.newRef).toBe("library/home/home.html");
    expect(fs.existsSync(path.join(dir, "home.html"))).toBe(false);
    expect(fs.existsSync(path.join(dir, "img", "a.png"))).toBe(false);
    expect(fs.readFileSync(path.join(p.library, "home", "img", "a.png"), "utf8")).toBe("png");
    // site.css is also used by other.html, which stays: both have it.
    expect(fs.existsSync(path.join(dir, "site.css"))).toBe(true);
    expect(fs.existsSync(path.join(p.library, "home", "site.css"))).toBe(true);
    expect(fs.existsSync(path.join(p.library, "home", ".mokun", "home.html.artifact.json"))).toBe(
      true
    );
    expect(
      fs.existsSync(path.join(p.library, "home", ".mokun", "versions", "home.html", "v1.html"))
    ).toBe(true);
    expect(fs.existsSync(path.join(dir, ".mokun", "home.html.artifact.json"))).toBe(false);
    expect(fs.existsSync(path.join(dir, ".mokun", "other.html.artifact.json"))).toBe(true);
    expect(resolveChatFileRef(p.root, "sess-a", "artifacts/img/a.png")).toMatchObject({
      area: "library",
      ref: "library/home/img/a.png"
    });
  });

  it("names a second entry of the same name -2 and never overwrites", () => {
    const p = project();
    write(path.join(p.session, "artifacts", "dash", "dash.html"), "a");
    write(path.join(p.other, "artifacts", "dash", "dash.html"), "b");
    keepChatArtifact(p.root, "sess-a", "artifacts/dash/dash.html");
    expect(keepChatArtifact(p.root, "sess-b", "artifacts/dash/dash.html").newRef).toBe(
      "library/dash-2/dash.html"
    );
    expect(fs.readFileSync(path.join(p.library, "dash", "dash.html"), "utf8")).toBe("a");
    expect(fs.readFileSync(path.join(p.library, "dash-2", "dash.html"), "utf8")).toBe("b");
  });

  it("leaves the chat's unit intact when the move fails", () => {
    const p = project();
    write(path.join(p.session, "artifacts", "dash", "dash.html"), "v1");
    expect(() =>
      keepChatArtifact(p.root, "sess-a", "artifacts/dash/dash.html", {
        move: () => {
          throw new Error("disk full");
        }
      })
    ).toThrow("disk full");
    expect(fs.readFileSync(path.join(p.session, "artifacts", "dash", "dash.html"), "utf8")).toBe(
      "v1"
    );
    expect(fs.existsSync(path.join(p.library, "dash"))).toBe(false);
    expect(fs.existsSync(chatKeptRecordPath(p.session))).toBe(false);
  });

  it("puts a half-moved loose page back", () => {
    const p = project();
    const dir = path.join(p.session, "artifacts");
    write(path.join(dir, "home.html"), '<img src="a.png">');
    write(path.join(dir, "a.png"), "png");
    let moves = 0;
    expect(() =>
      keepChatArtifact(p.root, "sess-a", "artifacts/home.html", {
        move: (from, to) => {
          moves += 1;
          if (moves === 2) throw new Error("second step failed");
          moveTree(from, to);
        }
      })
    ).toThrow("second step failed");
    expect(fs.existsSync(path.join(dir, "home.html"))).toBe(true);
    expect(fs.existsSync(path.join(dir, "a.png"))).toBe(true);
    expect(fs.existsSync(path.join(p.library, "home"))).toBe(false);
  });

  it("refuses uploads, library files and an already kept file", () => {
    const p = project();
    write(path.join(p.session, "uploads", "a.pdf"));
    expect(() => keepChatArtifact(p.root, "sess-a", "uploads/a.pdf")).toThrow();
    write(path.join(p.session, "artifacts", "x", "x.html"));
    keepChatArtifact(p.root, "sess-a", "artifacts/x/x.html");
    expect(() => keepChatArtifact(p.root, "sess-a", "artifacts/x/x.html")).toThrow();
    expect(() => keepChatArtifact(p.root, "sess-a", "library/x/x.html")).toThrow();
  });
});

describe("a kept file in listings and refs", () => {
  beforeEach(() => {
    vi.stubEnv("HOME", makeTempDirSync("mokun-chat-keep-home-"));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("resolves the old ref and absolute path to the library file, for the keeping chat only", () => {
    const p = project();
    write(path.join(p.session, "artifacts", "dash", "dash.html"), "v1");
    keepChatArtifact(p.root, "sess-a", "artifacts/dash/dash.html");
    const expected = { area: "library", ref: "library/dash/dash.html" };
    expect(resolveChatFileRef(p.root, "sess-a", "artifacts/dash/dash.html")).toMatchObject(
      expected
    );
    expect(
      resolveChatFileRef(p.root, "sess-a", path.join(p.session, "artifacts", "dash", "dash.html"))
    ).toMatchObject(expected);
    // Another chat has its own artifacts/.
    expect(resolveChatFileRef(p.root, "sess-b", "artifacts/dash/dash.html")).toMatchObject({
      area: "session"
    });
    expect(resolveChatFileRef(p.root, "sess-b", "library/dash/dash.html")).toMatchObject(expected);
  });

  it("keeps a skill's output in the skill group after Keep", () => {
    const p = project();
    write(path.join(p.session, "skill_output", "deck", "deck.html"), "<h1>v1</h1>");
    keepChatArtifact(p.root, "sess-a", "skill_output/deck/deck.html");

    const [kept] = listChatFiles(p.root, "sess-a").entries;
    expect(kept).toMatchObject({ area: "library", category: "skill" });
  });

  it("lists the file once, flagged for the chat that kept it, and the project once", () => {
    const p = project();
    write(path.join(p.session, "artifacts", "dash", "dash.html"), "<h1>v1</h1>");
    keepChatArtifact(p.root, "sess-a", "artifacts/dash/dash.html");

    const mine = listChatFiles(p.root, "sess-a").entries;
    expect(mine.map((entry) => entry.path)).toEqual(["library/dash/dash.html"]);
    expect(mine[0]).toMatchObject({
      area: "library",
      promoted: true,
      sourceSessionId: "sess-a",
      keptFrom: "artifacts/dash/dash.html",
      category: "created",
      canOpenInDesign: true
    });
    expect(mine[0]?.lineageFacts).toBeUndefined();
    const theirs = listChatFiles(p.root, "sess-b").entries;
    expect(theirs[0]).toMatchObject({ promoted: true, sourceSessionId: "sess-a" });
    expect(theirs[0]?.keptFrom).toBeUndefined();
    expect(theirs[0]?.category).toBe("library");

    const catalog = listProjectArtifacts([{ projectId: "p1", projectRoot: p.root }]).entries;
    expect(catalog.map((entry) => entry.path)).toEqual(["library/dash/dash.html"]);
    expect(catalog[0]).toMatchObject({ sessionId: "sess-a", sourceSessionId: "sess-a" });
  });

  it("reports no source change, no vanished source and no copies for a kept entry", () => {
    const p = project();
    write(path.join(p.session, "artifacts", "dash", "dash.html"), "v1");
    keepChatArtifact(p.root, "sess-a", "artifacts/dash/dash.html");
    write(path.join(p.library, "dash", "dash.html"), "v2");
    const entry = listChatFiles(p.root, "sess-b").entries.find((e) => e.area === "library");
    expect(entry?.lineageFacts).toBeUndefined();
    expect(fs.existsSync(path.join(p.session, "artifacts", "dash"))).toBe(false);
  });

  it("ignores and prunes a record whose kept file is gone, so the chat may create the path again", () => {
    const p = project();
    write(path.join(p.session, "artifacts", "dash", "dash.html"), "v1");
    keepChatArtifact(p.root, "sess-a", "artifacts/dash/dash.html");
    expect(keptLocation(p.session, "artifacts/dash/dash.html")?.ref).toBe("library/dash/dash.html");
    fs.rmSync(path.join(p.library, "dash"), { recursive: true });
    expect(keptLocation(p.session, "artifacts/dash/dash.html")).toBeNull();
    expect(readKeptMoves(p.session)).toEqual([]);
    expect(resolveChatFileRef(p.root, "sess-a", "artifacts/dash/dash.html").area).toBe("session");
  });

  it("forgets the record when the kept file is removed, through the mover it is given", () => {
    const p = project();
    write(path.join(p.session, "artifacts", "dash", "dash.html"), "v1");
    keepChatArtifact(p.root, "sess-a", "artifacts/dash/dash.html");
    const seen: string[] = [];
    removeChatLibraryEntry(p.root, "sess-b", "library/dash/dash.html", (from, to) => {
      seen.push(from);
      moveTree(from, to);
    });
    expect(seen).toEqual([path.join(p.library, "dash")]);
    expect(readKeptMoves(p.session)).toEqual([]);
  });

  it("survives the deletion of the chat that kept it", () => {
    const p = project();
    write(path.join(p.session, "artifacts", "dash", "dash.html"), "v1");
    write(path.join(p.session, "artifacts", "draft.md"), "d");
    keepChatArtifact(p.root, "sess-a", "artifacts/dash/dash.html");
    removeChatSessionTrees([p.session], mokunConfigDir());
    expect(fs.existsSync(p.session)).toBe(false);
    expect(fs.readFileSync(path.join(p.library, "dash", "dash.html"), "utf8")).toBe("v1");
    const entry = listChatFiles(p.root, "sess-b").entries.find((e) => e.area === "library");
    expect(entry).toMatchObject({ sourceSessionId: "sess-a", promoted: true });
  });
});

describe("merging the copies chats made before Keep", () => {
  beforeEach(() => {
    vi.stubEnv("HOME", makeTempDirSync("mokun-chat-keep-home-"));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  function copyOf(p: ReturnType<typeof project>, unit: string): void {
    copyArtifactUnit(p.session, unit, path.join(p.library, path.basename(unit)), {
      source: { kind: "chat", sessionId: "sess-a", ref: unit },
      target: { kind: "library", ref: `library/${path.basename(unit)}` }
    });
  }

  it("merges an identical pair, reports a differing one and is idempotent", () => {
    const p = project();
    write(path.join(p.session, "artifacts", "same", "same.html"), "<p>same</p>");
    write(path.join(p.session, "artifacts", "edited", "edited.html"), "<p>1</p>");
    copyOf(p, "artifacts/same");
    copyOf(p, "artifacts/edited");
    write(path.join(p.session, "artifacts", "edited", "edited.html"), "<p>2</p>");

    const pairs = findLibraryCopyPairs(p.root);
    expect(pairs.map((pair) => `${pair.libraryRef}:${pair.identical}`).sort()).toEqual([
      "library/edited:false",
      "library/same:true"
    ]);
    for (const pair of pairs.filter((candidate) => candidate.identical)) {
      mergeLibraryCopyPair(p.root, pair);
    }

    expect(fs.existsSync(path.join(p.session, "artifacts", "same"))).toBe(false);
    expect(fs.existsSync(path.join(p.session, "artifacts", "edited", "edited.html"))).toBe(true);
    expect(readLineage(path.join(p.library, "same"))).toMatchObject({ kept: true });
    expect(readLineage(path.join(p.library, "same"))?.base).toBeUndefined();
    expect(resolveChatFileRef(p.root, "sess-a", "artifacts/same/same.html")).toMatchObject({
      area: "library",
      ref: "library/same/same.html"
    });
    // Nothing identical is left; the differing pair is untouched and still reported.
    expect(findLibraryCopyPairs(p.root).map((pair) => pair.libraryRef)).toEqual(["library/edited"]);
    expect(findLibraryCopyPairs(p.root)[0]?.identical).toBe(false);
    expect(unitVersion(p.session, "artifacts/edited").hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("leaves hand-off entries, entries of another chat's missing unit and kept files alone", () => {
    const p = project();
    write(path.join(p.library, "handoff", "pages", "a", "index.html"), "<p>a</p>");
    write(path.join(p.session, "artifacts", "gone", "gone.html"), "g");
    copyOf(p, "artifacts/gone");
    fs.rmSync(path.join(p.session, "artifacts", "gone"), { recursive: true });
    write(path.join(p.session, "artifacts", "k", "k.html"), "k");
    keepChatArtifact(p.root, "sess-a", "artifacts/k/k.html");
    expect(findLibraryCopyPairs(p.root)).toEqual([]);
  });
});
