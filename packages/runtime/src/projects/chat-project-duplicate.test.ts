import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";

import { createChatProject, updateChatProject } from "./chat-project-admin.js";
import { findChatProject, readChatProjectIndex } from "../chat/chat-project-index.js";
import { projectsRoot } from "../chat/chat-project-manifest.js";
import { duplicateChatProject } from "./chat-project-duplicate.js";
import { resolveLibraryDocument, setFileInContext } from "../chat/project-documents.js";

const dirs: string[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function temp(prefix: string): string {
  const dir = makeTempDirSync(prefix);
  dirs.push(dir);
  return dir;
}

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

describe("duplicateChatProject", () => {
  it("copies the design, its system and every chat's pages — not the conversations", () => {
    vi.stubEnv("MOKUN_DESIGN_PACK_DIR", temp("mokun-no-pack-"));
    const configDir = temp("mokun-dup-");
    const source = createChatProject(configDir, {
      name: "Fitness",
      summary: "calm onboarding",
      design: { outputType: "app_mockup" }
    });
    updateChatProject(configDir, { id: source.id, instructions: "Use the brand voice." });
    const root = source.workspaceRoot;
    write(path.join(root, "DESIGN.md"), "# Acme");
    write(path.join(root, "design-system", "tokens.css"), ":root{}");
    write(path.join(root, "chats", "sess-a", "artifacts", "onboarding", "a.html"), "<p>A</p>");
    write(
      path.join(
        root,
        "chats",
        "sess-a",
        "artifacts",
        "onboarding",
        ".mokun",
        "specs",
        "a.html.comments.json"
      ),
      '{"revision":1,"comments":[]}'
    );
    write(path.join(root, "chats", "sess-a", "uploads", "photo.png"), "x");
    write(path.join(root, "chats", "sess-b", "artifacts", "deck", "deck.html"), "<p>D</p>");

    const copy = duplicateChatProject(configDir, source.id, new Set(["Fitness", "Fitness copy"]));
    expect(copy).toMatchObject({
      name: "Fitness copy 2",
      instructions: "Use the brand voice.",
      design: { outputType: "app_mockup" }
    });
    const target = findChatProject(configDir, copy!.id)!;
    expect(target.rootPath).not.toBe(root);
    expect(readFileSync(path.join(target.rootPath, "DESIGN.md"), "utf8")).toBe("# Acme");
    expect(existsSync(path.join(target.rootPath, "design-system", "tokens.css"))).toBe(true);

    const chats = readdirSync(path.join(target.rootPath, "chats"));
    expect(chats).toHaveLength(2);
    expect(chats).not.toContain("sess-a");
    const pages = chats.flatMap((chat) =>
      readdirSync(path.join(target.rootPath, "chats", chat, "artifacts"))
    );
    expect(pages.sort()).toEqual(["deck", "onboarding"]);
    const onboarding = chats.find((chat) =>
      existsSync(path.join(target.rootPath, "chats", chat, "artifacts", "onboarding"))
    )!;
    const chatDir = path.join(target.rootPath, "chats", onboarding);
    expect(existsSync(path.join(chatDir, "artifacts", "onboarding", ".mokun", "specs"))).toBe(true);
    const withUploads = chats.find((chat) =>
      existsSync(path.join(target.rootPath, "chats", chat, "uploads", "photo.png"))
    );
    expect(withUploads).toBe(onboarding);
  });

  it("keeps a project file In context in the copy, pointing at the copy's own library", () => {
    vi.stubEnv("MOKUN_DESIGN_PACK_DIR", temp("mokun-no-pack-"));
    const configDir = temp("mokun-dup-");
    const source = createChatProject(configDir, { name: "Fitness" });
    write(path.join(source.workspaceRoot, "library", "plan", "plan.md"), "# plan");
    expect(setFileInContext(source.workspaceRoot, "library/plan/plan.md", true).success).toBe(true);

    const copy = duplicateChatProject(configDir, source.id, new Set(["Fitness"]))!;
    const target = findChatProject(configDir, copy.id)!;
    expect(target.documents).toMatchObject([{ ref: "library/plan/plan.md" }]);
    expect(resolveLibraryDocument(target.rootPath, "library/plan/plan.md")).toBe(
      path.join(target.rootPath, "library", "plan", "plan.md")
    );
  });

  it("does not copy the recently-deleted files of the original", () => {
    vi.stubEnv("MOKUN_DESIGN_PACK_DIR", temp("mokun-no-pack-"));
    const configDir = temp("mokun-dup-");
    const source = createChatProject(configDir, { name: "Fitness" });
    const root = source.workspaceRoot;
    write(path.join(root, "library", "hero", "hero.html"), "<p>H</p>");
    write(path.join(root, ".mokun", "deleted", "a1b2c3d4e5f6", "entry", "old.html"), "<p>old</p>");

    const copy = duplicateChatProject(configDir, source.id, new Set(["Fitness"]))!;
    const target = findChatProject(configDir, copy.id)!;
    expect(existsSync(path.join(target.rootPath, "library", "hero", "hero.html"))).toBe(true);
    expect(existsSync(path.join(target.rootPath, ".mokun", "deleted"))).toBe(false);
  });

  it("carries library, documents, read-only paths and memory links; keeps modification times", () => {
    vi.stubEnv("MOKUN_DESIGN_PACK_DIR", temp("mokun-no-pack-"));
    const configDir = temp("mokun-dup-");
    const other = createChatProject(configDir, { name: "Brand" });
    const source = createChatProject(configDir, { name: "Fitness", brief: "Plan the app" });
    const root = source.workspaceRoot;
    write(path.join(root, "library", "hero", "hero.html"), "<p>H</p>");
    write(path.join(root, "documents", "notes.txt"), "notes");
    write(path.join(root, "chats", "sess-a", "skill_output", "report.md"), "# r");
    const old = new Date("2025-03-04T10:00:00Z");
    utimesSync(path.join(root, "library", "hero", "hero.html"), old, old);
    updateChatProject(configDir, {
      id: source.id,
      memoryLinks: [other.id],
      readOnlyPaths: [{ path: "/data/spec", label: "Spec", isDirectory: true }],
      documents: [{ storedPath: "documents/notes.txt", name: "notes.txt" }],
      pinned: true
    });

    const copy = duplicateChatProject(configDir, source.id, new Set(["Fitness"]))!;
    const target = findChatProject(configDir, copy.id)!;
    expect(target).toMatchObject({
      memoryLinks: [other.id],
      readOnlyPaths: [{ path: "/data/spec", label: "Spec" }],
      documents: [{ storedPath: "documents/notes.txt" }],
      pinned: null
    });
    expect(target.pendingBrief).toBeUndefined();
    expect(readFileSync(path.join(target.rootPath, "documents", "notes.txt"), "utf8")).toBe(
      "notes"
    );
    const copied = path.join(target.rootPath, "library", "hero", "hero.html");
    expect(readFileSync(copied, "utf8")).toBe("<p>H</p>");
    expect(statSync(copied).mtimeMs).toBe(old.getTime());
    const [chat] = readdirSync(path.join(target.rootPath, "chats"));
    expect(
      existsSync(path.join(target.rootPath, "chats", chat!, "skill_output", "report.md"))
    ).toBe(true);
  });

  it("keeps links that stay inside the project and drops ones that leave it; skips special files", () => {
    vi.stubEnv("MOKUN_DESIGN_PACK_DIR", temp("mokun-no-pack-"));
    const configDir = temp("mokun-dup-");
    const outside = temp("mokun-outside-");
    const source = createChatProject(configDir, { name: "Links" });
    const root = source.workspaceRoot;
    write(path.join(root, "library", "a", "a.html"), "<p>A</p>");
    symlinkSync(path.join(root, "library", "a"), path.join(root, "library", "abs-link"));
    symlinkSync("a", path.join(root, "library", "rel-link"));
    symlinkSync(outside, path.join(root, "library", "away"));
    execFileSync("mkfifo", [path.join(root, "library", "pipe")]);

    const copy = duplicateChatProject(configDir, source.id, new Set())!;
    const target = findChatProject(configDir, copy.id)!;
    const library = path.join(target.rootPath, "library");
    expect(readlinkSync(path.join(library, "abs-link"))).toBe(path.join(library, "a"));
    expect(readlinkSync(path.join(library, "rel-link"))).toBe("a");
    expect(readFileSync(path.join(library, "abs-link", "a.html"), "utf8")).toBe("<p>A</p>");
    expect(() => lstatSync(path.join(library, "away"))).toThrow();
    expect(() => lstatSync(path.join(library, "pipe"))).toThrow();
  });

  it("leaves no project behind when the copy fails", () => {
    vi.stubEnv("MOKUN_DESIGN_PACK_DIR", temp("mokun-no-pack-"));
    const configDir = temp("mokun-dup-");
    const source = createChatProject(configDir, { name: "Broken" });
    const locked = path.join(source.workspaceRoot, "library", "locked.txt");
    write(locked, "x");
    chmodSync(locked, 0o000);
    try {
      expect(() => duplicateChatProject(configDir, source.id, new Set())).toThrow();
    } finally {
      chmodSync(locked, 0o600);
    }
    expect(readChatProjectIndex(configDir).projects.map((p) => p.id)).not.toContain("x");
    expect(
      readChatProjectIndex(configDir).projects.filter((p) => p.name !== "Mokun Chat")
    ).toHaveLength(1);
    expect(readdirSync(projectsRoot(configDir))).toEqual([path.basename(source.workspaceRoot)]);
  });

  it("answers null for an unknown project", () => {
    expect(duplicateChatProject(temp("mokun-dup-"), "nope", new Set())).toBeNull();
  });
});
