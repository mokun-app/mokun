import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import {
  type ChatFileArea,
  chatFileToolPath,
  isDesignSeedablePage,
  listChatFiles,
  listProjectArtifacts,
  resolveChatFileAcrossRoots,
  resolveChatFileRef
} from "./chat-files.js";
import { copyArtifactUnit } from "./design-unit-copy.js";
import { chatGeneratedImagesDir } from "../tools/chat-generated-images.js";
import { chatProjectLibraryRoot, chatSessionRoot } from "../workspace/chat-session-layout.js";

function write(file: string, content = "x"): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function project(): { root: string; session: string; library: string } {
  const root = makeTempDirSync("mokun-chat-files-");
  return { root, session: chatSessionRoot(root, "sess-a"), library: chatProjectLibraryRoot(root) };
}

/** A library copy of a chat unit, as chats made them before Keep moved files. */
function legacyCopy(p: { root: string; library: string }, sessionId: string, unit: string): void {
  const name = path.basename(unit);
  copyArtifactUnit(chatSessionRoot(p.root, sessionId), unit, path.join(p.library, name), {
    source: { kind: "chat", sessionId, ref: unit },
    target: { kind: "library", ref: `library/${name}` }
  });
}

describe("resolveChatFileRef", () => {
  it("resolves session refs, library refs and absolute paths inside either root", () => {
    const p = project();
    expect(resolveChatFileRef(p.root, "sess-a", "artifacts/x/x.html")).toMatchObject({
      ref: "artifacts/x/x.html",
      area: "session",
      abs: path.join(p.session, "artifacts", "x", "x.html")
    });
    expect(resolveChatFileRef(p.root, "sess-a", "library/x/x.html")).toMatchObject({
      ref: "library/x/x.html",
      area: "library",
      abs: path.join(p.library, "x", "x.html")
    });
    expect(resolveChatFileRef(p.root, "sess-a", path.join(p.library, "x", "x.html")).ref).toBe(
      "library/x/x.html"
    );
    expect(resolveChatFileRef(p.root, "sess-a", path.join(p.session, "uploads", "a.pdf")).ref).toBe(
      "uploads/a.pdf"
    );
  });

  it("reads a bare path as the artifact tools do: under artifacts/", () => {
    const p = project();
    expect(resolveChatFileRef(p.root, "sess-a", "garden-site/index.html")).toMatchObject({
      ref: "artifacts/garden-site/index.html",
      area: "session",
      abs: path.join(p.session, "artifacts", "garden-site", "index.html")
    });
    expect(resolveChatFileRef(p.root, "sess-a", "./plan.md").ref).toBe("artifacts/plan.md");
    expect(resolveChatFileRef(p.root, "sess-a", "uploads/a.pdf").ref).toBe("uploads/a.pdf");
  });

  it("refuses other chats, traversal and paths outside the chat areas", () => {
    const p = project();
    expect(() => resolveChatFileRef(p.root, "sess-a", "../sess-b/artifacts/x.html")).toThrow();
    expect(() =>
      resolveChatFileRef(
        p.root,
        "sess-a",
        path.join(chatSessionRoot(p.root, "sess-b"), "artifacts", "x.html")
      )
    ).toThrow();
    expect(() => resolveChatFileRef(p.root, "sess-a", ".mokun/checkpoints/x")).toThrow();
    expect(() => resolveChatFileRef(p.root, "sess-a", "/etc/passwd")).toThrow();
  });

  it("refuses a symlink that escapes the session folder", () => {
    const p = project();
    const outside = makeTempDirSync("mokun-chat-files-outside-");
    write(path.join(outside, "secret.txt"), "secret");
    fs.mkdirSync(path.join(p.session, "artifacts"), { recursive: true });
    fs.symlinkSync(outside, path.join(p.session, "artifacts", "link"));
    expect(() => resolveChatFileRef(p.root, "sess-a", "artifacts/link/secret.txt")).toThrow(
      /outside/
    );
  });

  it("names a library file by absolute path and a session file by its ref for tools", () => {
    const p = project();
    expect(chatFileToolPath(resolveChatFileRef(p.root, "sess-a", "artifacts/x/x.html"))).toBe(
      "artifacts/x/x.html"
    );
    expect(chatFileToolPath(resolveChatFileRef(p.root, "sess-a", "library/x/x.html"))).toBe(
      path.join(p.library, "x", "x.html").split(path.sep).join("/")
    );
  });
});

describe("listChatFiles", () => {
  it("lists this chat's files and the project library — never other chats", () => {
    const p = project();
    write(path.join(p.session, "artifacts", "dash", "dash.html"));
    write(path.join(p.session, "artifacts", "dash", ".mokun", "dash.html.artifact.json"));
    write(path.join(p.session, "uploads", "brief.pdf"));
    write(path.join(p.session, "skill_output", "tmp", "scratch.html"));
    write(path.join(p.session, "skill_output", "_src_deck.html"));
    // run_analysis programs are work files, the data they wrote is a deliverable.
    write(path.join(p.session, "artifacts", "scripts", "rechnungen.py"));
    write(path.join(p.session, "artifacts", "data", "rechnungen.csv"));
    write(path.join(chatSessionRoot(p.root, "sess-b"), "artifacts", "other", "other.html"));
    write(path.join(p.library, "shared", "shared.html"));

    const listing = listChatFiles(p.root, "sess-a");
    expect(listing.sessionRoot).toBe(p.session);
    expect(listing.libraryRoot).toBe(p.library);
    expect(listing.entries.map((entry) => `${entry.area}:${entry.path}`).sort()).toEqual([
      "library:library/shared/shared.html",
      "session:artifacts/dash/dash.html",
      "session:artifacts/data/rechnungen.csv",
      "session:skill_output/_src_deck.html",
      "session:uploads/brief.pdf"
    ]);
    const categories = Object.fromEntries(listing.entries.map((e) => [e.path, e.category]));
    expect(categories).toEqual({
      "library/shared/shared.html": "library",
      "artifacts/dash/dash.html": "created",
      "artifacts/data/rechnungen.csv": "created",
      "skill_output/_src_deck.html": "skill",
      "uploads/brief.pdf": "uploaded"
    });
  });
});

describe("canOpenInDesign", () => {
  it("flags only HTML pages of the chat's artifacts", () => {
    const p = project();
    write(path.join(p.session, "artifacts", "fern", "index.html"), "<title>Fern</title>");
    write(path.join(p.session, "artifacts", "flyer.htm"), "<title>Flyer</title>");
    write(path.join(p.session, "artifacts", "fern", "notes.md"));
    write(path.join(p.session, "artifacts", "report", "report.pdf"));
    write(path.join(p.session, "uploads", "mockup.html"));
    write(path.join(p.session, "skill_output", "deck.html"));
    write(path.join(p.library, "kept", "kept.html"));

    const flagged = listChatFiles(p.root, "sess-a")
      .entries.filter((entry) => entry.canOpenInDesign)
      .map((entry) => entry.path)
      .sort();

    expect(flagged).toEqual(["artifacts/fern/index.html", "artifacts/flyer.htm"]);
  });

  it("is the rule the design seed enforces", () => {
    const refs: Array<[string, ChatFileArea]> = [
      ["artifacts/fern/index.html", "session"],
      ["artifacts/flyer.htm", "session"],
      ["artifacts/flyer.pdf", "session"],
      ["skill_output/deck.html", "session"],
      ["uploads/mockup.html", "session"],
      ["library/kept/kept.html", "library"]
    ];
    expect(refs.map(([ref, area]) => isDesignSeedablePage(ref, area))).toEqual([
      true,
      true,
      false,
      false,
      false,
      false
    ]);
  });
});

describe("listProjectArtifacts", () => {
  it("lists every chat's deliverables and the library — no uploads, no work files", () => {
    const p = project();
    const other = chatSessionRoot(p.root, "sess-b");
    write(path.join(p.session, "artifacts", "dash", "dash.html"));
    write(
      path.join(p.session, "artifacts", "dash", ".mokun", "dash.html.artifact.json"),
      JSON.stringify({ spec: { kind: "dashboard", schemaVersion: 1, path: "x" } })
    );
    write(path.join(p.session, "uploads", "brief.pdf"));
    write(path.join(p.session, "skill_output", "tmp", "scratch.html"));
    write(path.join(p.session, "artifacts", "scripts", "calc.py"));
    write(path.join(other, "skill_output", "deck.pptx"));
    write(path.join(other, "artifacts", "page.html"));
    write(path.join(p.library, "shared", "shared.html"));

    const listing = listProjectArtifacts([{ projectId: "p1", projectRoot: p.root }]);
    expect(listing.truncated).toBe(false);
    expect(
      listing.entries.map((entry) => `${entry.area}:${entry.sessionId ?? "-"}:${entry.path}`).sort()
    ).toEqual([
      "library:-:library/shared/shared.html",
      "session:sess-a:artifacts/dash/dash.html",
      "session:sess-b:artifacts/page.html",
      "session:sess-b:skill_output/deck.pptx"
    ]);
    expect(listing.entries.every((entry) => entry.projectId === "p1")).toBe(true);
    expect(listing.entries.find((e) => e.path === "artifacts/dash/dash.html")?.specKind).toBe(
      "dashboard"
    );
    expect(listing.entries.find((e) => e.path === "artifacts/page.html")?.specKind).toBeUndefined();
    expect(
      listing.entries
        .filter((entry) => entry.canOpenInDesign)
        .map((entry) => `${entry.sessionId}:${entry.path}`)
        .sort()
    ).toEqual(["sess-a:artifacts/dash/dash.html", "sess-b:artifacts/page.html"]);
  });

  it("marks promoted chat files, names the source chat of library copies, sorts and caps", () => {
    const p = project();
    write(path.join(p.session, "artifacts", "dash", "dash.html"));
    legacyCopy(p, "sess-a", "artifacts/dash");
    write(path.join(p.session, "artifacts", "notes.md"));
    const second = makeTempDirSync("mokun-chat-files-second-");
    write(path.join(chatSessionRoot(second, "sess-c"), "artifacts", "c.html"));
    const times: Array<[string, number]> = [
      [path.join(p.session, "artifacts", "dash", "dash.html"), 1_000],
      [path.join(p.library, "dash", "dash.html"), 2_000],
      [path.join(p.session, "artifacts", "notes.md"), 3_000],
      [path.join(chatSessionRoot(second, "sess-c"), "artifacts", "c.html"), 4_000]
    ];
    for (const [file, seconds] of times) fs.utimesSync(file, seconds, seconds);

    const listing = listProjectArtifacts([
      { projectId: "p1", projectRoot: p.root },
      { projectId: "p2", projectRoot: second },
      { projectId: "dup", projectRoot: p.root }
    ]);
    expect(listing.entries.map((e) => `${e.projectId}:${e.path}`)).toEqual([
      "p2:artifacts/c.html",
      "p1:artifacts/notes.md",
      "p1:library/dash/dash.html",
      "p1:artifacts/dash/dash.html"
    ]);
    expect(listing.entries.find((e) => e.path === "artifacts/dash/dash.html")?.promoted).toBe(true);
    expect(listing.entries.find((e) => e.path === "library/dash/dash.html")).toMatchObject({
      sessionId: "sess-a",
      sourceSessionId: "sess-a"
    });

    const capped = listProjectArtifacts([{ projectId: "p1", projectRoot: p.root }], 2);
    expect(capped.truncated).toBe(true);
    expect(capped.entries.map((e) => e.path)).toEqual([
      "artifacts/notes.md",
      "library/dash/dash.html"
    ]);
  });
});

describe("resolveChatFileAcrossRoots", () => {
  it("prefers the root where the file exists", () => {
    const a = project();
    const b = project();
    write(path.join(b.session, "artifacts", "x", "x.html"));
    const file = resolveChatFileAcrossRoots([a.root, b.root], "sess-a", "artifacts/x/x.html");
    expect(file.projectRoot).toBe(b.root);
    expect(
      resolveChatFileAcrossRoots([a.root, b.root], "sess-a", "artifacts/missing.html").projectRoot
    ).toBe(a.root);
  });
});

describe("generated images of a chat", () => {
  beforeEach(() => {
    vi.stubEnv("HOME", makeTempDirSync("mokun-generated-images-home-"));
    vi.stubEnv("APPDATA", "");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("lists the chat's images as uploads and resolves their refs, never another chat's", () => {
    const p = project();
    write(path.join(chatGeneratedImagesDir("sess-a"), "image-aa11.png"), "a");
    write(path.join(chatGeneratedImagesDir("sess-a"), "image-bb22.jpg"), "bb");
    write(path.join(chatGeneratedImagesDir("sess-b"), "image-cc33.png"), "c");
    const entries = listChatFiles(p.root, "sess-a").entries;
    const images = entries.filter((e) => e.path.startsWith("uploads/generated-images/"));
    expect(images.map((e) => e.path).sort()).toEqual([
      "uploads/generated-images/image-aa11.png",
      "uploads/generated-images/image-bb22.jpg"
    ]);
    expect(images[0]).toMatchObject({ area: "session", category: "uploaded" });
    const ref = resolveChatFileRef(p.root, "sess-a", "uploads/generated-images/image-aa11.png");
    expect(ref.abs).toBe(path.join(chatGeneratedImagesDir("sess-a"), "image-aa11.png"));
    expect(resolveChatFileRef(p.root, "sess-a", ref.abs).ref).toBe(
      "uploads/generated-images/image-aa11.png"
    );
    expect(() =>
      resolveChatFileRef(p.root, "sess-a", "uploads/generated-images/image-cc33.png")
    ).not.toThrow();
    expect(
      resolveChatFileRef(p.root, "sess-a", "uploads/generated-images/image-cc33.png").abs
    ).not.toContain("sess-b");
    expect(() =>
      resolveChatFileRef(
        p.root,
        "sess-a",
        path.join(chatGeneratedImagesDir("sess-b"), "image-cc33.png")
      )
    ).toThrow();
  });

  it("lists nothing, without an error, for a chat that generated no image", () => {
    const p = project();
    expect(listChatFiles(p.root, "sess-a").entries).toEqual([]);
  });
});
