import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import {
  buildWorkspaceGrants,
  displayGrantedPath,
  makeWorkspaceGrant,
  mergeGrantKnowledgeSources,
  normalizeWorkspaceGrants,
  primaryWriteGrantPath,
  resolveGrantedReadPath,
  resolveGrantedWritePath,
  resolveReadSandboxRoots,
  resolveWorkspaceGrants,
  resolveWriteSandboxRoots,
  WORKSPACE_GRANT_ORIGINS
} from "./sandbox-roots.js";

describe("workspace grants", () => {
  it("code mode has no grants — its only root is workspaceRoot", () => {
    expect(resolveWorkspaceGrants({})).toEqual([]);
    expect(resolveReadSandboxRoots({})).toEqual([]);
    expect(resolveWriteSandboxRoots({})).toEqual([]);
    expect(primaryWriteGrantPath({})).toBeNull();
  });

  it("maps the single-folder UI state onto a typed grant list", () => {
    const grants = buildWorkspaceGrants({
      workingFolder: "/tmp/work/",
      readOnlyRoots: ["/tmp/ref"]
    });
    expect(grants).toEqual([
      {
        id: "working-folder:/tmp/work",
        path: "/tmp/work",
        access: "write",
        origin: "working-folder",
        label: "work"
      },
      {
        id: "project-context:/tmp/ref",
        path: "/tmp/ref",
        access: "read",
        origin: "project-context",
        label: "ref"
      }
    ]);
    expect(resolveWriteSandboxRoots({ grants })).toEqual(["/tmp/work"]);
    expect(resolveReadSandboxRoots({ grants })).toEqual(["/tmp/ref", "/tmp/work"]);
  });

  it("read-only grants never reach a write root — only writable origins carry write", () => {
    for (const origin of WORKSPACE_GRANT_ORIGINS) {
      const grant = makeWorkspaceGrant(origin, "/tmp/x", "write");
      expect(grant.access).toBe(
        origin === "working-folder" ||
          origin === "project-library" ||
          origin === "allowed-write-path"
          ? "write"
          : "read"
      );
    }
    const grants = normalizeWorkspaceGrants([
      { origin: "project-context", path: "/tmp/ref", access: "write" },
      { origin: "skill", path: "/tmp/skill", access: "write" }
    ]);
    expect(resolveWriteSandboxRoots({ grants })).toEqual([]);
  });

  it("origins are a fixed enum; persisted grants with other origins are dropped", () => {
    expect(WORKSPACE_GRANT_ORIGINS).toEqual([
      "working-folder",
      "project-library",
      "allowed-write-path",
      "project-context",
      "in-context-file",
      "skill"
    ]);
    const grants = normalizeWorkspaceGrants([
      { origin: "mcp", path: "/tmp/a", access: "write" },
      { origin: "working-folder", path: "/tmp/b", access: "write" },
      { origin: "working-folder", path: "", access: "write" },
      "junk"
    ]);
    expect(grants.map((grant) => grant.path)).toEqual(["/tmp/b"]);
  });

  it("the project library is writable but never the primary grant relative paths resolve into", () => {
    const libraryOnly = buildWorkspaceGrants({ projectLibrary: "/tmp/p/library" });
    expect(resolveWriteSandboxRoots({ grants: libraryOnly })).toEqual(["/tmp/p/library"]);
    expect(primaryWriteGrantPath({ grants: libraryOnly })).toBeNull();
    const both = buildWorkspaceGrants({
      projectLibrary: "/tmp/p/library",
      workingFolder: "/tmp/work"
    });
    expect(primaryWriteGrantPath({ grants: both })).toBe("/tmp/work");
    expect(resolveWriteSandboxRoots({ grants: both })).toEqual(["/tmp/work", "/tmp/p/library"]);
  });

  it("projects remembered always-allow folders as write grants (never the primary)", () => {
    const grants = buildWorkspaceGrants({
      workingFolder: "/tmp/work",
      allowedWriteRoots: ["/tmp/notes/", "/tmp/work"]
    });
    expect(grants).toContainEqual({
      id: "allowed-write-path:/tmp/notes",
      path: "/tmp/notes",
      access: "write",
      origin: "allowed-write-path",
      label: "Always-allowed folder"
    });
    // The working folder keeps its own origin when the paths collide (write wins).
    expect(
      grants.filter((grant) => grant.path === "/tmp/work").map((grant) => grant.origin)
    ).toEqual(["working-folder"]);
    expect(primaryWriteGrantPath({ grants })).toBe("/tmp/work");
    expect(resolveWriteSandboxRoots({ grants })).toEqual(["/tmp/work", "/tmp/notes"]);
  });

  it("an always-allow folder wins over a read-only root for the same path (write wins)", () => {
    const grants = buildWorkspaceGrants({
      allowedWriteRoots: ["/tmp/notes"],
      readOnlyRoots: ["/tmp/notes"]
    });
    expect(grants).toEqual([
      {
        id: "allowed-write-path:/tmp/notes",
        path: "/tmp/notes",
        access: "write",
        origin: "allowed-write-path",
        label: "Always-allowed folder"
      }
    ]);
  });

  it("explicit grants win over the legacy pair", () => {
    const grants = [makeWorkspaceGrant("working-folder", "/tmp/new", "write")];
    expect(
      resolveWorkspaceGrants({ grants, workingFolder: "/tmp/old", readOnlyRoots: ["/tmp/r"] })
    ).toEqual(grants);
  });

  it("merges every grant into the knowledge sources exactly once", () => {
    const merged = mergeGrantKnowledgeSources(
      [{ path: "/tmp/ref", kind: "read-only", label: "Ref" }],
      { workingFolder: "/tmp/work", readOnlyRoots: ["/tmp/ref"] }
    );
    expect(merged).toEqual([
      { path: "/tmp/ref", kind: "read-only", label: "Ref" },
      { path: "/tmp/work", kind: "read-only", label: "work" }
    ]);
  });
});

describe("granted path resolution", () => {
  it("reads relative paths from the working folder and refuses escapes", async () => {
    const workspaceRoot = await makeTempDir("mokun-grant-ws-");
    const folder = await makeTempDir("mokun-grant-folder-");
    await writeFile(path.join(folder, "Lizenzen.xlsx"), "x");
    const ctx = { workspaceRoot, grants: buildWorkspaceGrants({ workingFolder: folder }) };
    expect(resolveGrantedReadPath("Lizenzen.xlsx", ctx)).toBe(path.join(folder, "Lizenzen.xlsx"));
    expect(resolveGrantedReadPath(path.join(folder, "Lizenzen.xlsx"), ctx)).toBe(
      path.join(folder, "Lizenzen.xlsx")
    );
    expect(() => resolveGrantedReadPath("/etc/hosts", ctx)).toThrow();
    // Reserved chat trees still resolve into the chat storage.
    expect(resolveGrantedReadPath("uploads/a.csv", ctx)).toBe(
      path.join(workspaceRoot, "uploads/a.csv")
    );
  });

  it("a read grant on a single file makes that file readable and nothing beside it", async () => {
    const workspaceRoot = await makeTempDir("mokun-grant-ws-");
    const project = await makeTempDir("mokun-grant-project-");
    await writeFile(path.join(project, "DESIGN.md"), "# Brand");
    await writeFile(path.join(project, "other.md"), "x");
    const ctx = {
      workspaceRoot,
      grants: buildWorkspaceGrants({ readOnlyRoots: [path.join(project, "DESIGN.md")] })
    };
    expect(resolveGrantedReadPath(path.join(project, "DESIGN.md"), ctx)).toBe(
      path.join(project, "DESIGN.md")
    );
    expect(() => resolveGrantedReadPath(path.join(project, "other.md"), ctx)).toThrow();
    expect(() => resolveGrantedWritePath(path.join(project, "DESIGN.md"), ctx)).toThrow();
  });

  it("writes only into write grants — a read-only grant is refused", async () => {
    const workspaceRoot = await makeTempDir("mokun-grant-ws-");
    const folder = await makeTempDir("mokun-grant-folder-");
    const reference = await makeTempDir("mokun-grant-ref-");
    await mkdir(path.join(reference, "sub"), { recursive: true });
    const ctx = {
      workspaceRoot,
      grants: buildWorkspaceGrants({ workingFolder: folder, readOnlyRoots: [reference] })
    };
    expect(resolveGrantedWritePath("out.csv", ctx)).toBe(path.join(folder, "out.csv"));
    expect(resolveGrantedReadPath(path.join(reference, "sub"), ctx)).toBe(
      path.join(reference, "sub")
    );
    expect(() => resolveGrantedWritePath(path.join(reference, "x.csv"), ctx)).toThrow();
  });

  it("displays grant files absolutely and workspace files relative to the root", async () => {
    // In chat mode the workspace root is the chat session folder.
    const workspaceRoot = path.join(await makeTempDir("mokun-grant-ws-"), "chats", "s1");
    const folder = await makeTempDir("mokun-grant-folder-");
    const ctx = { workspaceRoot, grants: buildWorkspaceGrants({ workingFolder: folder }) };
    expect(displayGrantedPath(path.join(folder, "a.xlsx"), ctx)).toBe(
      path.join(folder, "a.xlsx").split(path.sep).join("/")
    );
    expect(displayGrantedPath(path.join(workspaceRoot, "artifacts/r.docx"), ctx)).toBe(
      "artifacts/r.docx"
    );
  });
});

describe("grants of a folder the native picker canonicalized on Windows", () => {
  it("carry the plain path, so they compare with the paths a page or tool names", () => {
    const plain = makeWorkspaceGrant("working-folder", "C:\\Users\\alice\\site", "write");
    const verbatim = makeWorkspaceGrant("working-folder", "\\\\?\\C:\\Users\\alice\\site", "write");
    expect(verbatim.path).toBe(plain.path);
    expect(verbatim.id).toBe(plain.id);
    const stored = normalizeWorkspaceGrants([
      { origin: "working-folder", access: "write", path: "\\\\?\\C:\\Users\\alice\\site" }
    ]);
    expect(stored.map((grant) => grant.path)).toEqual([plain.path]);
  });
});
