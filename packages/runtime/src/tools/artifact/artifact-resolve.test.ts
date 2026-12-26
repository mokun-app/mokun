import { describe, expect, it } from "vitest";
import path from "node:path";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { makeTempDirSync } from "@mokun/core/test-support";
import { assertBesideArtifact, resolveArtifactPath } from "./artifact-resolve.js";
import { buildWorkspaceGrants } from "../sandbox-roots.js";

describe("resolveArtifactPath", () => {
  // A chat session root IS the workspace root: no logical → physical mapping.
  const root = "/tmp/chat-project/chats/sess-art";
  const library = "/tmp/chat-project/library";

  it("resolves artifacts/ under the workspace root and reports the same path", () => {
    const resolved = resolveArtifactPath(root, "artifacts/documents/paper.docx");
    expect(resolved.abs).toBe(path.resolve(root, "artifacts/documents/paper.docx"));
    expect(resolved.rel).toBe("artifacts/documents/paper.docx");
  });

  it("treats a bare folder path as an artifacts/ path", () => {
    expect(resolveArtifactPath(root, "board/board.html").rel).toBe("artifacts/board/board.html");
  });

  it("accepts an absolute path inside the project library grant", () => {
    const grants = buildWorkspaceGrants({ projectLibrary: library });
    const file = `${library}/dashboard/dashboard.html`;
    const resolved = resolveArtifactPath(root, file, { grants });
    expect(resolved.abs).toBe(file);
    expect(resolved.rel).toBe(file);
  });

  it("resolves library/<entry>/… to the project library, not artifacts/library", () => {
    const grants = buildWorkspaceGrants({ projectLibrary: library });
    const resolved = resolveArtifactPath(root, "library/dashboard/dashboard.html", { grants });
    expect(resolved.abs).toBe(`${library}/dashboard/dashboard.html`);
    expect(() => resolveArtifactPath(root, "library/../secret.html", { grants })).toThrow(
      /artifacts\//
    );
    // No library grant: the name is an ordinary artifacts/ folder.
    expect(resolveArtifactPath(root, "library/x.html").rel).toBe("artifacts/library/x.html");
  });

  it("rejects absolute paths outside the root and the library", () => {
    expect(() => resolveArtifactPath(root, "/tmp/elsewhere/x.html")).toThrow(/artifacts\//);
    const grants = buildWorkspaceGrants({ workingFolder: "/tmp/work" });
    expect(() => resolveArtifactPath(root, "/tmp/work/x.html", { grants })).toThrow(/artifacts\//);
  });

  it("rejects traversal out of artifacts/", () => {
    expect(() => resolveArtifactPath(root, "artifacts/../../secret.html")).toThrow();
  });
});

describe("resolveArtifactPath through links", () => {
  function setup() {
    const base = makeTempDirSync("artifact-links-");
    const root = path.join(base, "chat");
    const outside = path.join(base, "home");
    mkdirSync(path.join(root, "artifacts"), { recursive: true });
    mkdirSync(path.join(outside, ".ssh"), { recursive: true });
    writeFileSync(path.join(outside, ".zshrc"), "export A=1\n");
    return { base, root, outside };
  }

  it("refuses a file link that points out of the workspace", () => {
    const { root, outside } = setup();
    symlinkSync(path.join(outside, ".zshrc"), path.join(root, "artifacts", "notes.md"));
    expect(() => resolveArtifactPath(root, "artifacts/notes.md")).toThrow(/artifacts\//);
  });

  it("refuses a dangling link, whose target the write would create", () => {
    const { root, outside } = setup();
    symlinkSync(path.join(outside, "new-file"), path.join(root, "artifacts", "dangling.md"));
    expect(() => resolveArtifactPath(root, "artifacts/dangling.md")).toThrow(/artifacts\//);
  });

  it("refuses a file below a linked directory", () => {
    const { root, outside } = setup();
    symlinkSync(path.join(outside, ".ssh"), path.join(root, "artifacts", "assets"));
    expect(() => resolveArtifactPath(root, "artifacts/assets/authorized_keys")).toThrow(
      /artifacts\//
    );
    expect(() => resolveArtifactPath(root, "artifacts/assets/deep/new/x.png")).toThrow(
      /artifacts\//
    );
  });

  it("refuses an artifacts/ directory that is itself a link out", () => {
    const base = makeTempDirSync("artifact-root-link-");
    const root = path.join(base, "chat");
    const outside = path.join(base, "home");
    mkdirSync(root, { recursive: true });
    mkdirSync(outside, { recursive: true });
    symlinkSync(outside, path.join(root, "artifacts"));
    expect(() => resolveArtifactPath(root, "artifacts/x.html")).toThrow(/artifacts\//);
  });

  it("refuses a library file whose folder links out of the library", () => {
    const { base, root, outside } = setup();
    const library = path.join(base, "library");
    mkdirSync(library, { recursive: true });
    symlinkSync(outside, path.join(library, "board"));
    const grants = buildWorkspaceGrants({ projectLibrary: library });
    expect(() => resolveArtifactPath(root, `${library}/board/x.html`, { grants })).toThrow(
      /artifacts\//
    );
  });

  it("keeps a link that stays inside artifacts/ and names starting with two dots", () => {
    const { root } = setup();
    mkdirSync(path.join(root, "artifacts", "real"), { recursive: true });
    symlinkSync(path.join(root, "artifacts", "real"), path.join(root, "artifacts", "alias"));
    expect(resolveArtifactPath(root, "artifacts/alias/page.html").rel).toBe(
      "artifacts/alias/page.html"
    );
    expect(resolveArtifactPath(root, "artifacts/..notes/page.html").rel).toBe(
      "artifacts/..notes/page.html"
    );
  });

  it("refuses derived metadata whose .mokun folder links out", () => {
    const { root, outside } = setup();
    symlinkSync(path.join(outside, ".ssh"), path.join(root, "artifacts", ".mokun"));
    const artifact = resolveArtifactPath(root, "artifacts/board.html").abs;
    expect(() =>
      assertBesideArtifact(artifact, path.join(path.dirname(artifact), ".mokun", "specs", "x.json"))
    ).toThrow(/artifacts\//);
    expect(() =>
      assertBesideArtifact(artifact, path.join(path.dirname(artifact), "board.html.spec.json"))
    ).not.toThrow();
  });
});
