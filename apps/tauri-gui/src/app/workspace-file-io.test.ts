import { describe, expect, it, vi } from "vitest";
import { chatFileIO, createWorkspaceFileIO } from "./workspace-file-io.js";

type Outcome =
  | { kind: "ok"; id: string; result: unknown }
  | { kind: "transportError"; id: string; message: string };

function io(respond: (method: string, params: unknown) => Outcome) {
  const executeRaw = vi.fn(async (method: string, params?: unknown) => respond(method, params));
  return { executeRaw, fileIO: createWorkspaceFileIO({ executeRaw }) };
}

const ok = (result: unknown): Outcome => ({ kind: "ok", id: "1", result });

describe("createWorkspaceFileIO", () => {
  it("decodes runtime fuzzy search hits and drops malformed ones", async () => {
    const { executeRaw, fileIO } = io(() =>
      ok({
        success: true,
        results: [{ path: "src/app.ts", score: 90, positions: [4, 5, "x"] }, { score: 1 }],
        candidateCount: 2,
        truncated: false
      })
    );
    expect(await fileIO.searchFiles("app", 20)).toEqual([
      { path: "src/app.ts", score: 90, positions: [4, 5] }
    ]);
    expect(executeRaw).toHaveBeenCalledWith("searchWorkspaceFiles", { query: "app", limit: 20 });
  });

  it("runs checkpointed file operations and reports the undo run id", async () => {
    const { executeRaw, fileIO } = io((_method, params) => {
      const request = params as { op: string };
      return request.op === "delete"
        ? ok({ success: false, error: "Permission denied" })
        : ok({ success: true, path: "lib/a.ts", runId: "run-1" });
    });
    expect(await fileIO.fileOperation("rename", "src/a.ts", { newPath: "lib/a.ts" })).toEqual({
      ok: true,
      path: "lib/a.ts",
      runId: "run-1"
    });
    expect(executeRaw).toHaveBeenLastCalledWith("workspaceFileOperation", {
      op: "rename",
      path: "src/a.ts",
      newPath: "lib/a.ts"
    });
    expect(await fileIO.fileOperation("delete", "x")).toEqual({
      ok: false,
      error: "Permission denied"
    });
  });

  it("reads text with a size cap and base64 previews with mime + size", async () => {
    const { executeRaw, fileIO } = io((_method, params) => {
      const request = params as { encoding?: string };
      return request.encoding === "base64"
        ? ok({
            success: true,
            contentBase64: "iVBO",
            mimeType: "image/png",
            modifiedAtMs: 3,
            sizeBytes: 3
          })
        : ok({ success: false, error: "File too large (5.0MB)", sizeBytes: 5_242_880 });
    });
    expect(await fileIO.readFile("big.log", { maxBytes: 1024 })).toEqual({
      ok: false,
      error: "File too large (5.0MB)",
      sizeBytes: 5_242_880
    });
    expect(executeRaw).toHaveBeenLastCalledWith("readWorkspaceFile", {
      path: "big.log",
      maxBytes: 1024
    });
    expect(await fileIO.readFileBase64("a.png")).toEqual({
      ok: true,
      contentBase64: "iVBO",
      mimeType: "image/png",
      modifiedAtMs: 3,
      sizeBytes: 3
    });
  });

  it("hands on the refusal's machine-readable reason", async () => {
    const { fileIO } = io(() =>
      ok({ success: false, error: "Not a text file: a.bin", reason: "not_text_file" })
    );
    expect(await fileIO.readFile("a.bin")).toEqual({
      ok: false,
      error: "Not a text file: a.bin",
      reason: "not_text_file"
    });
  });

  it("surfaces transport failures and write conflicts", async () => {
    const { fileIO } = io((method) =>
      method === "writeWorkspaceFile"
        ? ok({ success: false, conflict: true })
        : { kind: "transportError", id: "1", message: "offline" }
    );
    expect(await fileIO.writeFile("a.ts", "x", 1)).toEqual({ ok: false, conflict: true });
    await expect(fileIO.listDir("")).rejects.toThrow("offline");
    await expect(fileIO.searchFiles("a")).rejects.toThrow("offline");
  });

  it("sends the root enum on every explorer call of a working-folder io and on no workspace call", async () => {
    const respond = (method: string): Outcome => {
      if (method === "listWorkspaceFiles") return ok({ success: true, entries: [] });
      if (method === "readWorkspaceFile") return ok({ success: true, content: "x" });
      if (method === "searchWorkspaceFiles") return ok({ success: true, results: [] });
      return ok({ success: true, path: "a.md", runId: "run-1", undoPath: "/f/a.md" });
    };
    const folder = io(respond);
    const folderIO = createWorkspaceFileIO({ executeRaw: folder.executeRaw }, "working-folder");
    await folderIO.listDir("docs", { depth: 1, includeHidden: true });
    await folderIO.readFile("a.md", { maxBytes: 10 });
    await folderIO.readFileBase64("p.png");
    await folderIO.searchFiles("a", 5);
    await folderIO.fileOperation("createFile", "a.md", { content: "" });
    expect(folder.executeRaw.mock.calls).toEqual([
      [
        "listWorkspaceFiles",
        { path: "docs", depth: 1, includeHidden: true, root: "working-folder" }
      ],
      ["readWorkspaceFile", { path: "a.md", maxBytes: 10, root: "working-folder" }],
      ["readWorkspaceFile", { path: "p.png", encoding: "base64", root: "working-folder" }],
      ["searchWorkspaceFiles", { query: "a", limit: 5, root: "working-folder" }],
      [
        "workspaceFileOperation",
        { op: "createFile", path: "a.md", content: "", root: "working-folder" }
      ]
    ]);

    const workspace = io(respond);
    await workspace.fileIO.listDir("docs");
    await workspace.fileIO.searchFiles("a");
    await workspace.fileIO.fileOperation("delete", "a.md");
    for (const [, params] of workspace.executeRaw.mock.calls) {
      expect(params).not.toHaveProperty("root");
    }
  });

  it("returns the working folder's undo path next to the folder-relative one", async () => {
    const { fileIO } = io(() =>
      ok({ success: true, path: "docs/a.md", runId: "run-1", undoPath: "/f/docs/a.md" })
    );
    expect(await fileIO.fileOperation("rename", "a.md", { newPath: "docs/a.md" })).toEqual({
      ok: true,
      path: "docs/a.md",
      runId: "run-1",
      undoPath: "/f/docs/a.md"
    });
  });

  it("reads the working folder status, null without a folder, and throws on failure", async () => {
    let answer: unknown = {
      success: true,
      root: "/f",
      access: "write",
      changes: [{ path: "a.md", change: "created", runId: "r", undoPath: "/f/a.md" }]
    };
    const { executeRaw, fileIO } = io(() => ok(answer));
    expect(await fileIO.workingFolderStatus()).toEqual({
      root: "/f",
      access: "write",
      changes: [{ path: "a.md", change: "created", runId: "r", undoPath: "/f/a.md" }],
      truncated: false
    });
    expect(executeRaw).toHaveBeenCalledWith("workingFolderStatus", {});
    answer = { success: true };
    expect(await fileIO.workingFolderStatus()).toBeNull();
    answer = { success: false, error: "No session" };
    await expect(fileIO.workingFolderStatus()).rejects.toThrow("No session");
  });
});

describe("chatFileIO", () => {
  it("reads and saves the shown chat's own copy, for that chat whoever is in front", async () => {
    const executeRaw = vi.fn(async () => ok({ success: true, content: "x", modifiedAtMs: 7 }));
    const copyIO = chatFileIO({ executeRaw }, { workingCopyRoot: "/p/copy", sessionId: "chat-a" });
    await copyIO.readFile("a.ts");
    expect(executeRaw).toHaveBeenLastCalledWith(
      "readWorkspaceFile",
      { path: "a.ts", root: "working-copy" },
      { sessionId: "chat-a" }
    );
    await copyIO.writeFile("a.ts", "y", 7);
    expect(executeRaw).toHaveBeenLastCalledWith(
      "writeWorkspaceFile",
      { path: "a.ts", content: "y", expectedModifiedAtMs: 7, root: "working-copy" },
      { sessionId: "chat-a" }
    );
  });

  it("names no root for a chat in the project folder, nor for the project's own files", async () => {
    const executeRaw = vi.fn(async () => ok({ success: true, content: "x" }));
    await chatFileIO({ executeRaw }, { workingCopyRoot: null, sessionId: "chat-a" }).readFile("a");
    expect(executeRaw).toHaveBeenLastCalledWith("readWorkspaceFile", { path: "a" });
    await chatFileIO({ executeRaw }, { workingCopyRoot: "/p/copy", sessionId: "chat-a" })
      .forRoot("workspace")
      .readFile("a");
    expect(executeRaw).toHaveBeenLastCalledWith(
      "readWorkspaceFile",
      { path: "a" },
      { sessionId: "chat-a" }
    );
  });
});
