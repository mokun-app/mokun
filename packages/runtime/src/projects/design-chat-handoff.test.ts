import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { keepChatArtifact } from "../chat/chat-keep.js";
import { listChatFiles } from "../chat/chat-files.js";
import { chatSessionRoot } from "../workspace/chat-session-layout.js";
import { normalizeDesignProjectFact } from "../tools/artifact/design-project.js";
import { seedDesignFromChatPage } from "./design-chat-seed.js";
import { writeDesignToLibrary } from "./design-chat-handoff.js";

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

function design(): string {
  const root = makeTempDirSync("mokun-design-handoff-");
  write(path.join(root, "DESIGN.md"), "# Wild Fern");
  write(path.join(root, "design-system", "tokens.css"), ":root{}");
  const chat = chatSessionRoot(root, "sess-a");
  write(path.join(chat, "artifacts", "pitch", "index.html"), "<title>Pitch</title>");
  write(path.join(chat, "artifacts", "pitch", ".mokun", "pins.json"), "{}");
  write(path.join(chat, "artifacts", "teaser.html"), "<title>Teaser</title>");
  return root;
}

const handoff = (designRoot: string, targetRoot: string, designProjectId = "fern-1a2b3c") =>
  writeDesignToLibrary({
    designRoot,
    designProjectId,
    designName: "Wild Fern",
    folderName: "Brand",
    targetProjectId: "shop-9z",
    targetRoot
  });

describe("writeDesignToLibrary", () => {
  it("copies the newest pages and the design system into the target's library with provenance", () => {
    const root = design();
    const target = makeTempDirSync("mokun-design-handoff-target-");

    const copy = handoff(root, target);

    expect(copy?.ref).toBe("library/Wild Fern");
    expect(copy?.pages.sort()).toEqual(["pitch", "teaser"]);
    // Whichever design is newest, the ref names a page that exists in the copy (a loose page too).
    expect([
      "library/Wild Fern/pages/pitch/index.html",
      "library/Wild Fern/pages/teaser/teaser.html"
    ]).toContain(copy?.openRef);
    expect(existsSync(path.join(target, ...(copy?.openRef ?? "").split("/")))).toBe(true);
    const dir = path.join(target, "library", "Wild Fern");
    expect(readFileSync(path.join(dir, "DESIGN.md"), "utf8")).toBe("# Wild Fern");
    expect(existsSync(path.join(dir, "design-system", "tokens.css"))).toBe(true);
    expect(existsSync(path.join(dir, "pages", "pitch", "index.html"))).toBe(true);
    // The chat's own .mokun/ stays behind; the copy carries its lineage and the base it was taken at.
    expect(readdirSync(path.join(dir, "pages", "pitch", ".mokun")).sort()).toEqual([
      "base",
      "lineage.json"
    ]);
    expect(existsSync(path.join(dir, "pages", "teaser", "teaser.html"))).toBe(true);

    const entries = listChatFiles(target, "sess-x").entries.filter((e) => e.area === "library");
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) {
      expect(entry.handedOffFrom).toMatchObject({
        designProjectId: "fern-1a2b3c",
        designName: "Wild Fern",
        folderName: "Brand"
      });
      expect(entry.sourceSessionId).toBeUndefined();
    }
  });

  it("replaces its own copy on a repeat hand-off and never overwrites another origin's folder", () => {
    const root = design();
    const target = makeTempDirSync("mokun-design-handoff-target-");
    handoff(root, target);
    const dir = path.join(target, "library", "Wild Fern");
    write(path.join(dir, "stale.txt"), "old");
    write(
      path.join(chatSessionRoot(root, "sess-a"), "artifacts", "pitch", "index.html"),
      "<title>Pitch 2</title>"
    );

    expect(handoff(root, target)?.ref).toBe("library/Wild Fern");
    expect(existsSync(path.join(dir, "stale.txt"))).toBe(false);
    expect(readFileSync(path.join(dir, "pages", "pitch", "index.html"), "utf8")).toContain(
      "Pitch 2"
    );

    // Another design with the same name gets its own folder.
    expect(handoff(root, target, "fern-ffffff")?.ref).toBe("library/Wild Fern-2");
    // A chat's keep of a same-named unit does not collide either.
    write(
      path.join(chatSessionRoot(target, "sess-b"), "artifacts", "Wild Fern", "a.html"),
      "<p>x</p>"
    );
    expect(keepChatArtifact(target, "sess-b", "artifacts/Wild Fern/a.html").newRef).toBe(
      "library/Wild Fern-3/a.html"
    );
  });

  it("answers null for a design without pages and writes nothing", () => {
    const root = makeTempDirSync("mokun-design-handoff-empty-");
    const target = makeTempDirSync("mokun-design-handoff-target-");
    expect(handoff(root, target)).toBeNull();
    expect(existsSync(path.join(target, "library", "Wild Fern"))).toBe(false);
  });
});

describe("seedDesignFromChatPage", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("copies a page's folder into the design's chat and names it as that chat does", () => {
    const source = makeTempDirSync("mokun-design-seed-source-");
    const chat = chatSessionRoot(source, "sess-a");
    write(
      path.join(chat, "artifacts", "landing", "index.html"),
      "<title>Landing &amp; more</title>"
    );
    write(path.join(chat, "artifacts", "landing", "hero.css"), "h1{}");
    const target = makeTempDirSync("mokun-design-seed-target-");

    const seed = seedDesignFromChatPage({
      projectRoots: [source],
      sessionId: "sess-a",
      ref: "artifacts/landing/index.html",
      sourceProjectId: "chat-1",
      designProjectId: "design-1",
      designRoot: target,
      designSessionId: "seed-1"
    });

    expect(seed).toEqual({
      title: "Landing & more",
      ref: "artifacts/landing/index.html",
      source: {
        kind: "chat",
        projectId: "chat-1",
        sessionId: "sess-a",
        ref: "artifacts/landing/index.html",
        title: "Landing & more"
      }
    });
    const copied = path.join(chatSessionRoot(target, "seed-1"), "artifacts", "landing");
    expect(existsSync(path.join(copied, "index.html"))).toBe(true);
    expect(existsSync(path.join(copied, "hero.css"))).toBe(true);
    // The chat keeps its own copy.
    expect(existsSync(path.join(chat, "artifacts", "landing", "index.html"))).toBe(true);
  });

  it("opens a page its chat kept in the project, by the old ref and by the library ref", () => {
    vi.stubEnv("HOME", makeTempDirSync("mokun-design-seed-home-"));
    const source = makeTempDirSync("mokun-design-seed-source-");
    const chat = chatSessionRoot(source, "sess-a");
    write(path.join(chat, "artifacts", "landing", "index.html"), "<title>Landing</title>");
    write(path.join(chat, "artifacts", "landing", "hero.css"), "h1{}");
    keepChatArtifact(source, "sess-a", "artifacts/landing/index.html");
    const target = makeTempDirSync("mokun-design-seed-target-");

    for (const [ref, designSessionId] of [
      ["artifacts/landing/index.html", "seed-1"],
      ["library/landing/index.html", "seed-2"]
    ] as const) {
      const seed = seedDesignFromChatPage({
        projectRoots: [source],
        sessionId: "sess-a",
        ref,
        sourceProjectId: "chat-1",
        designProjectId: "design-1",
        designRoot: target,
        designSessionId
      });
      expect(seed.ref).toBe("artifacts/landing/index.html");
      const copied = path.join(chatSessionRoot(target, designSessionId), "artifacts", "landing");
      expect(existsSync(path.join(copied, "hero.css"))).toBe(true);
    }
  });

  it("carries a loose page with the files it references and refuses non-pages", () => {
    const source = makeTempDirSync("mokun-design-seed-source-");
    const chat = chatSessionRoot(source, "sess-a");
    write(path.join(chat, "artifacts", "flyer.html"), '<link rel="stylesheet" href="flyer.css">');
    write(path.join(chat, "artifacts", "flyer.css"), "p{}");
    write(path.join(chat, "uploads", "brief.pdf"), "pdf");
    const target = makeTempDirSync("mokun-design-seed-target-");
    const input = {
      projectRoots: [source],
      sessionId: "sess-a",
      sourceProjectId: "chat-1",
      designProjectId: "design-1",
      designRoot: target,
      designSessionId: "seed-1"
    };

    const seed = seedDesignFromChatPage({ ...input, ref: "artifacts/flyer.html" });

    expect(seed.ref).toBe("artifacts/flyer/flyer.html");
    const copied = path.join(chatSessionRoot(target, "seed-1"), "artifacts", "flyer");
    expect(existsSync(path.join(copied, "flyer.css"))).toBe(true);
    expect(() => seedDesignFromChatPage({ ...input, ref: "uploads/brief.pdf" })).toThrow();
    expect(() => seedDesignFromChatPage({ ...input, ref: "artifacts/missing.html" })).toThrow();
  });

  it("accepts exactly the pages the file listing flags", () => {
    const source = makeTempDirSync("mokun-design-seed-source-");
    const chat = chatSessionRoot(source, "sess-a");
    write(path.join(chat, "artifacts", "landing", "index.html"), "<title>Landing</title>");
    write(path.join(chat, "artifacts", "landing", "notes.md"), "notes");
    write(path.join(chat, "uploads", "mockup.html"), "<title>Mockup</title>");
    const target = makeTempDirSync("mokun-design-seed-target-");

    for (const entry of listChatFiles(source, "sess-a").entries) {
      const seed = () =>
        seedDesignFromChatPage({
          projectRoots: [source],
          sessionId: "sess-a",
          ref: entry.path,
          sourceProjectId: "chat-1",
          designProjectId: "design-1",
          designRoot: target,
          designSessionId: "seed-1"
        });
      if (entry.canOpenInDesign) expect(seed).not.toThrow();
      else expect(seed).toThrow();
    }
  });
});

describe("design origin", () => {
  it("is kept when well formed and dropped when malformed", () => {
    const fact = (origin: unknown) => normalizeDesignProjectFact({ outputType: "auto", origin });
    expect(
      fact({ projectId: "chat-1", sessionId: "sess-a", title: "  A  title " })?.origin
    ).toEqual({
      kind: "chat",
      projectId: "chat-1",
      sessionId: "sess-a",
      title: "A title"
    });
    // A record from before sources had a kind is a chat's; a legacy workspace source reads as an origin.
    expect(fact({ projectId: "chat-1", sessionId: "sess-a" })?.origin).toMatchObject({
      kind: "chat"
    });
    expect(
      normalizeDesignProjectFact({
        outputType: "auto",
        workspaceSource: { path: "/work/shop", page: "docs/a.html" }
      })?.origin
    ).toEqual({ kind: "workspace", path: "/work/shop", ref: "docs/a.html" });
    expect(fact({ projectId: "../x", sessionId: "sess-a" })?.origin).toBeUndefined();
    expect(fact({ projectId: "chat-1", sessionId: "../sess" })?.origin).toBeUndefined();
    expect(fact("chat-1")?.origin).toBeUndefined();
  });
});
