import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { writeAgentRunToLibrary } from "./agent-run-library.js";
import { writeLineage } from "../tools/artifact/artifact-lineage.js";
import { keepChatArtifact } from "./chat-keep.js";
import { listChatFiles, listProjectArtifacts } from "./chat-files.js";
import { chatProjectLibraryRoot, chatSessionRoot } from "../workspace/chat-session-layout.js";
import { parseLibraryOrigin } from "./library-origin.js";
import { MAX_LIBRARY_ADD_BYTES, addFileToProjectLibrary } from "./library-add.js";

function write(file: string, content = "x"): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

const SESSION = "sess-a";

function project() {
  const root = fs.realpathSync(makeTempDirSync("mokun-library-origin-"));
  return { root, library: chatProjectLibraryRoot(root) };
}

/** The `origin` of every library entry of both listings, by ref. */
function originsByRef(root: string): Record<string, unknown> {
  const fromChat = listChatFiles(root, SESSION).entries.filter((e) => e.area === "library");
  const fromProject = listProjectArtifacts([{ projectId: "p", projectRoot: root }]).entries.filter(
    (e) => e.area === "library"
  );
  const chat = Object.fromEntries(fromChat.map((e) => [e.path, e.origin]));
  const projectWide = Object.fromEntries(fromProject.map((e) => [e.path, e.origin]));
  expect(projectWide).toEqual(chat);
  return chat;
}

beforeEach(() => {
  vi.stubEnv("HOME", makeTempDirSync("mokun-library-origin-home-"));
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("library entry origin", () => {
  it("reports each kind from what the runtime recorded, and none for an unknown entry", () => {
    const p = project();
    write(path.join(chatSessionRoot(p.root, SESSION), "artifacts", "dash", "dash.html"));
    keepChatArtifact(p.root, SESSION, "artifacts/dash/dash.html");
    write(path.join(p.library, "handoff", "pages", "home", "index.html"));
    writeLineage(path.join(p.library, "handoff", "pages", "home"), {
      source: { kind: "design", projectId: "design-1", title: "Landing", folderName: "Site" },
      target: { kind: "library", ref: "library/handoff/pages/home" },
      at: "2026-11-01T00:00:00.000Z"
    });
    writeAgentRunToLibrary({
      projectRoot: p.root,
      agent: "weekly-digest",
      title: "Digest",
      answer: "all quiet",
      at: new Date(2026, 10, 7, 8, 0, 5)
    });
    const source = path.join(makeTempDirSync("mokun-library-origin-src-"), "notes.txt");
    write(source, "mine");
    const added = addFileToProjectLibrary({ projectRoot: p.root, sourcePath: source });
    write(path.join(p.library, "legacy", "old.txt"));

    const origins = originsByRef(p.root);

    expect(origins["library/dash/dash.html"]).toEqual({ kind: "chat", sessionId: SESSION });
    expect(origins["library/handoff/pages/home/index.html"]).toEqual({
      kind: "design",
      designProjectId: "design-1",
      designName: "Landing",
      folderName: "Site"
    });
    const delivered = Object.keys(origins).find((ref) => ref.startsWith("library/agent-runs/"));
    expect(origins[delivered!]).toEqual({ kind: "automation", name: "weekly-digest" });
    expect(added.success && origins[`${added.ref}/notes.txt`]).toEqual({ kind: "user" });
    expect(Object.keys(origins)).toContain("library/legacy/old.txt");
    expect(origins["library/legacy/old.txt"]).toBeUndefined();
  });
});

describe("addFileToProjectLibrary", () => {
  it("copies into the named project's library and leaves the source untouched", () => {
    const a = project();
    const b = project();
    const source = path.join(makeTempDirSync("mokun-library-add-src-"), "Report.pdf");
    write(source, "bytes");
    const before = fs.statSync(source);

    const result = addFileToProjectLibrary({ projectRoot: a.root, sourcePath: source });

    expect(result).toMatchObject({ success: true, ref: "library/Report", name: "Report" });
    expect(fs.readFileSync(path.join(a.library, "Report", "Report.pdf"), "utf8")).toBe("bytes");
    expect(fs.existsSync(b.library)).toBe(false);
    expect(fs.readFileSync(source, "utf8")).toBe("bytes");
    expect(fs.statSync(source).mtimeMs).toBe(before.mtimeMs);
  });

  it("names a second add of the same name with -N and keeps a chosen file name", () => {
    const p = project();
    const source = path.join(makeTempDirSync("mokun-library-add-src-"), "a.txt");
    write(source);
    const first = addFileToProjectLibrary({ projectRoot: p.root, sourcePath: source });
    const second = addFileToProjectLibrary({
      projectRoot: p.root,
      sourcePath: source,
      filename: "a.txt"
    });
    expect([first, second].map((r) => r.success && r.ref)).toEqual(["library/a", "library/a-2"]);
  });

  it("copies a folder without its links or provenance records", () => {
    const p = project();
    const dir = path.join(makeTempDirSync("mokun-library-add-src-"), "pack");
    write(path.join(dir, "one.txt"));
    write(path.join(dir, "sub", "two.txt"));
    write(path.join(dir, ".mokun", "lineage.json"), "{}");
    fs.symlinkSync(path.join(dir, "one.txt"), path.join(dir, "link.txt"));

    const result = addFileToProjectLibrary({ projectRoot: p.root, sourcePath: dir });

    expect(result).toMatchObject({ success: true, ref: "library/pack" });
    const entry = path.join(p.library, "pack");
    expect(fs.existsSync(path.join(entry, "sub", "two.txt"))).toBe(true);
    expect(fs.existsSync(path.join(entry, "link.txt"))).toBe(false);
    expect(fs.existsSync(path.join(entry, ".mokun", "lineage.json"))).toBe(false);
    expect(originsByRef(p.root)["library/pack/one.txt"]).toEqual({ kind: "user" });
  });

  it("refuses a missing file, an oversize one and a path inside the project", () => {
    const p = project();
    const outside = makeTempDirSync("mokun-library-add-src-");
    const big = path.join(outside, "big.bin");
    fs.writeFileSync(big, Buffer.alloc(MAX_LIBRARY_ADD_BYTES + 1));
    const inside = path.join(p.root, "documents", "d.txt");
    write(inside);

    expect(
      addFileToProjectLibrary({ projectRoot: p.root, sourcePath: path.join(outside, "nope.txt") })
    ).toEqual({ success: false, error: "file not found" });
    expect(addFileToProjectLibrary({ projectRoot: p.root, sourcePath: big })).toEqual({
      success: false,
      error: "file too large"
    });
    expect(addFileToProjectLibrary({ projectRoot: p.root, sourcePath: inside })).toEqual({
      success: false,
      error: "that path is inside the project itself"
    });
    expect(fs.existsSync(p.library)).toBe(false);
  });
});

describe("parseLibraryOrigin", () => {
  it("reads each known kind with its fields", () => {
    expect(parseLibraryOrigin({ kind: "chat", sessionId: "s1" })).toEqual({
      kind: "chat",
      sessionId: "s1"
    });
    expect(
      parseLibraryOrigin({ kind: "design", designProjectId: "p", designName: "N", folderName: "f" })
    ).toEqual({ kind: "design", designProjectId: "p", designName: "N", folderName: "f" });
    expect(parseLibraryOrigin({ kind: "automation", name: "daily" })).toEqual({
      kind: "automation",
      name: "daily"
    });
    expect(parseLibraryOrigin({ kind: "user", extra: 1 })).toEqual({ kind: "user" });
  });

  it("drops a record that names no kind or misses its fields", () => {
    expect(parseLibraryOrigin({ kind: "chat" })).toBeUndefined();
    expect(parseLibraryOrigin({ kind: "design", designName: "N" })).toBeUndefined();
    expect(parseLibraryOrigin({ kind: "other" })).toBeUndefined();
    expect(parseLibraryOrigin("chat")).toBeUndefined();
  });
});
