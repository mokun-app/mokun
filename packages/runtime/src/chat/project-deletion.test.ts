import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deleteChatProjectData } from "./project-deletion.js";
import { ensureProjectStateDir } from "../project-state/project-state-dir.js";
import {
  getSessionsDir,
  saveSession,
  sessionStoredExists
} from "../agent/session/session-store.js";
import { defaultSettings } from "../settings/app-settings.js";
import { makeTempDirSync } from "@mokun/core/test-support";

const paths = vi.hoisted(() => ({ configDir: "" }));
vi.mock("@mokun/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@mokun/core")>()),
  getGlobalConfigDir: () => paths.configDir,
  getGlobalConfigDirFromEnv: () => paths.configDir
}));
vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs")>();
  return { ...fs, rmSync: vi.fn(fs.rmSync) };
});

let root: string;
let projectRoot: string;
let indexPath: string;
const deleteWorkspaceMemories = vi.fn<(hash: string) => void>();
function removeProject() {
  return deleteChatProjectData({
    configDir: root,
    workspaceRoot: projectRoot,
    projectId: "target",
    workspaceHash: "target-hash",
    memoryService: { deleteWorkspaceMemories }
  });
}
function writeIndex(projects: unknown[]) {
  writeFileSync(indexPath, JSON.stringify({ schemaVersion: 3, projects }));
}
const projectRecord = () => ({ id: "target", rootPath: projectRoot });
/** Every persisted byte of a session — record JSON + transcript rows. */
function persistedTranscript(id: string): string {
  const db = new DatabaseSync(path.join(getSessionsDir(), "sessions.db"), { readOnly: true });
  try {
    const row = db.prepare("SELECT record_json FROM sessions WHERE id = ?").get(id) as
      { record_json: string } | undefined;
    const messages = db
      .prepare("SELECT message_json FROM messages WHERE session_id = ? ORDER BY seq")
      .all(id) as Array<{ message_json: string }>;
    return JSON.stringify(row) + messages.map((entry) => entry.message_json).join("");
  } finally {
    db.close();
  }
}
function makeSession(id: string, workspaceRoot = projectRoot) {
  saveSession(
    id,
    { messages: [{ role: "user", text: "keep attribution", createdAt: 1 }] },
    defaultSettings,
    workspaceRoot
  );
}

beforeEach(() => {
  root = makeTempDirSync("mokun-project-delete-");
  paths.configDir = root;
  projectRoot = path.join(root, "Chat Projects", "Projects", "target");
  indexPath = path.join(root, "Chat Projects", "index.json");
  mkdirSync(projectRoot, { recursive: true });
  writeFileSync(
    path.join(projectRoot, ".mokun-chat-project.json"),
    JSON.stringify({ id: "target" })
  );
  writeIndex([
    projectRecord(),
    { id: "default-chat", rootPath: path.join(root, "Chat Workspace") }
  ]);
  deleteWorkspaceMemories.mockReset();
});
afterEach(() => {
  vi.mocked(rmSync).mockClear();
  rmSync(root, { recursive: true, force: true });
});

describe("runtime chat project deletion", () => {
  it("rejects an unsupported future index version", async () => {
    writeFileSync(
      indexPath,
      JSON.stringify({
        schemaVersion: 99,
        projects: [
          { id: "default-chat", rootPath: path.join(root, "Chat Workspace") },
          projectRecord()
        ]
      })
    );
    await expect(removeProject()).rejects.toThrow();
    expect(deleteWorkspaceMemories).not.toHaveBeenCalled();
    expect(existsSync(projectRoot)).toBe(true);
  });

  it("does not delete a replacement folder created while sessions are removed", async () => {
    makeSession("target-session");
    const { renameSync } = await import("node:fs");
    await expect(
      deleteChatProjectData({
        configDir: root,
        workspaceRoot: projectRoot,
        workspaceHash: "target-hash",
        memoryService: { deleteWorkspaceMemories },
        onSessionDeleted: () => {
          // Keep the old inode alive so the test cannot accidentally reuse it.
          renameSync(projectRoot, `${projectRoot}-old`);
          mkdirSync(projectRoot);
          writeFileSync(path.join(projectRoot, "keep.txt"), "replacement");
        }
      })
    ).rejects.toThrow(/folder changed/);
    expect(readFileSync(path.join(projectRoot, "keep.txt"), "utf8")).toBe("replacement");
  });
  it("deletes scoped data and leaves the index commit to Swift; retry after a lost response is safe", async () => {
    makeSession("target-session");
    makeSession("other-session", path.join(root, "other"));
    const before = readFileSync(indexPath, "utf8");
    expect((await removeProject()).deletedSessionIds).toEqual(["target-session"]);
    expect(existsSync(projectRoot)).toBe(false);
    expect(sessionStoredExists("target-session")).toBe(false);
    expect(sessionStoredExists("other-session")).toBe(true);
    expect(readFileSync(indexPath, "utf8")).toBe(before);
    expect((await removeProject()).deletedSessionIds).toEqual([]);
    expect(deleteWorkspaceMemories).toHaveBeenCalledWith("target-hash");
  });

  it("removes the recently-deleted files with the project folder", async () => {
    const stored = path.join(projectRoot, ".mokun", "deleted", "a1b2c3d4e5f6", "entry");
    mkdirSync(stored, { recursive: true });
    writeFileSync(path.join(stored, "old.html"), "x");
    await removeProject();
    expect(existsSync(path.join(projectRoot, ".mokun"))).toBe(false);
  });

  it("removes the project state of the project and of each of its chats", async () => {
    const chatRoot = path.join(projectRoot, "chats", "chat-1");
    mkdirSync(chatRoot, { recursive: true });
    const states = [projectRoot, chatRoot].map((dir) => ensureProjectStateDir(dir, root));
    const other = ensureProjectStateDir(path.join(root, "other"), root);
    for (const dir of states) expect(existsSync(dir)).toBe(true);

    await removeProject();

    for (const dir of states) expect(existsSync(dir)).toBe(false);
    expect(existsSync(other)).toBe(true);
  });

  it("keeps the folder when the memory delete fails and completes on retry", async () => {
    makeSession("target-session");
    deleteWorkspaceMemories.mockImplementationOnce(() => {
      throw new Error("memory unavailable");
    });
    await expect(removeProject()).rejects.toThrow("memory unavailable");
    expect(existsSync(projectRoot)).toBe(true);
    expect((await removeProject()).deletedSessionIds).toEqual([]);
    expect(deleteWorkspaceMemories).toHaveBeenCalledTimes(2);
    expect(existsSync(projectRoot)).toBe(false);
  });

  it("touches neither memories nor traces when a session cannot be validated for deletion", async () => {
    makeSession("target-session");
    const trace = path.join(root, "traces", "target-session", "trace.jsonl");
    mkdirSync(path.dirname(trace), { recursive: true });
    writeFileSync(trace, "{}\n");
    writeFileSync(path.join(getSessionsDir(), "target-session.json"), "not json at all");

    await expect(removeProject()).rejects.toThrow(/Cannot delete session/);

    expect(deleteWorkspaceMemories).not.toHaveBeenCalled();
    expect(existsSync(trace)).toBe(true);
    expect(sessionStoredExists("target-session")).toBe(true);
    expect(existsSync(projectRoot)).toBe(true);
  });

  it("retains session attribution when ancillary cleanup fails and allows a retry", async () => {
    makeSession("target-session");
    const events = path.join(getSessionsDir(), "target-session.events.jsonl");
    mkdirSync(events); // unlink must fail: deterministic I/O failure without chmod assumptions.
    await expect(removeProject()).rejects.toThrow();
    expect(sessionStoredExists("target-session")).toBe(true);
    expect(existsSync(projectRoot)).toBe(true);
    expect(deleteWorkspaceMemories).not.toHaveBeenCalled();
    rmSync(events, { recursive: true });
    expect((await removeProject()).deletedSessionIds).toEqual(["target-session"]);
  });

  it("propagates folder failures after sessions are removed and retries the remaining cleanup", async () => {
    makeSession("target-session");
    const actual = vi.mocked(rmSync).getMockImplementation()!;
    vi.mocked(rmSync)
      .mockImplementationOnce(actual)
      .mockImplementationOnce(() => {
        throw new Error("folder locked");
      });
    await expect(removeProject()).rejects.toThrow("folder locked");
    expect(existsSync(projectRoot)).toBe(true);
    expect(sessionStoredExists("target-session")).toBe(false);
    expect((await removeProject()).deletedSessionIds).toEqual([]);
    expect(existsSync(projectRoot)).toBe(false);
  });

  it.each(["shared", "last", "mismatched-id", "reused-folder", "symlink"])(
    "rejects %s before any memory mutation",
    async (kind) => {
      if (kind === "shared")
        writeIndex([{ ...projectRecord(), id: "default-chat" }, { id: "other" }]);
      if (kind === "last") writeIndex([projectRecord()]);
      if (kind === "mismatched-id")
        writeIndex([{ ...projectRecord(), id: "other" }, { id: "default-chat" }]);
      if (kind === "reused-folder")
        writeFileSync(path.join(projectRoot, ".mokun-chat-project.json"), '{"id":"replacement"}');
      if (kind === "symlink") {
        rmSync(projectRoot, { recursive: true });
        const outside = path.join(root, "outside");
        mkdirSync(outside);
        symlinkSync(outside, projectRoot);
      }
      await expect(removeProject()).rejects.toThrow();
      expect(deleteWorkspaceMemories).not.toHaveBeenCalled();
      expect(existsSync(projectRoot)).toBe(true);
    }
  );
});

describe("single-session cleanup", () => {
  async function removeSession(onCommit?: () => void) {
    const { deleteChatSessionData } = await import("./project-deletion.js");
    return deleteChatSessionData({
      id: "single",
      configDir: root,
      sessionsDir: path.join(root, "configured-sessions"),
      assertCanDelete: () => {},
      ...(onCommit ? { onCommit } : {})
    });
  }
  function resources() {
    makeSession("single");
    makeSession("keep");
    const files = {
      transcript: path.join(getSessionsDir(), "single.json"),
      events: path.join(root, "configured-sessions", "single.events.jsonl"),
      trace: path.join(root, "traces", "single", "trace.json"),
      deliverable: path.join(projectRoot, "chats", "single", "artifacts", "report.txt"),
      sharedUpload: path.join(projectRoot, "uploads", "shared", "source.txt"),
      otherDeliverable: path.join(projectRoot, "chats", "keep", "artifacts", "report.txt")
    };
    for (const [key, file] of Object.entries(files)) {
      if (key === "transcript") continue;
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, key);
    }
    return files;
  }
  it("removes exclusive resources and preserves project uploads and other sessions", async () => {
    const files = resources();
    expect(await removeSession()).toEqual({ ok: true });
    for (const key of ["events", "trace", "deliverable"] as const)
      expect(existsSync(files[key])).toBe(false);
    expect(sessionStoredExists("single")).toBe(false);
    expect(readFileSync(files.sharedUpload, "utf8")).toBe("sharedUpload");
    expect(readFileSync(files.otherDeliverable, "utf8")).toBe("otherDeliverable");
    expect(sessionStoredExists("keep")).toBe(true);
    expect(await removeSession()).toEqual({ ok: true });
  });
  it("runs the commit hook only for a delete that passed every refusal check", async () => {
    const files = resources();
    const onCommit = vi.fn();
    const foreign = path.join(root, "foreign");
    mkdirSync(path.join(foreign, "single"), { recursive: true });
    rmSync(path.join(root, "traces"), { recursive: true });
    symlinkSync(foreign, path.join(root, "traces"));
    expect((await removeSession(onCommit)).ok).toBe(false);
    expect(onCommit).not.toHaveBeenCalled();
    expect(existsSync(files.deliverable)).toBe(true);
    rmSync(path.join(root, "traces"));
    mkdirSync(path.dirname(files.trace), { recursive: true });
    expect((await removeSession(onCommit)).ok).toBe(true);
    expect(onCommit).toHaveBeenCalledTimes(1);
  });
  it("retains attribution after partial cleanup and resumes with a new invocation", async () => {
    const files = resources();
    const original = persistedTranscript("single");
    rmSync(files.events);
    mkdirSync(files.events);
    expect((await removeSession()).ok).toBe(false);
    expect(persistedTranscript("single")).toBe(original);
    expect(existsSync(files.deliverable)).toBe(false);
    rmSync(files.events, { recursive: true });
    expect(await removeSession()).toEqual({ ok: true });
    expect(readFileSync(files.sharedUpload, "utf8")).toBe("sharedUpload");
  });
  it.each(["traces", "chats"])(
    "rejects a redirected %s ancestor without deleting foreign files",
    async (kind) => {
      resources();
      const source =
        kind === "traces" ? path.join(root, "traces") : path.join(projectRoot, "chats");
      const foreign = path.join(root, "foreign");
      mkdirSync(path.join(foreign, "single"), { recursive: true });
      const kept = path.join(foreign, "single", "keep.txt");
      writeFileSync(kept, "foreign");
      rmSync(source, { recursive: true });
      symlinkSync(foreign, source);
      expect((await removeSession()).ok).toBe(false);
      expect(readFileSync(kept, "utf8")).toBe("foreign");
      expect(sessionStoredExists("single")).toBe(true);
    }
  );
  it.each(["trace", "deliverable"] as const)(
    "propagates %s cleanup failures and preserves retry identity",
    async (key) => {
      const files = resources();
      const fs = await vi.importActual<typeof import("node:fs")>("node:fs");
      vi.mocked(rmSync).mockImplementation((target, options) => {
        if (
          path.resolve(String(target)) ===
          realpathSync(
            key === "trace" ? path.dirname(files.trace) : path.join(projectRoot, "chats", "single")
          )
        ) {
          throw Object.assign(new Error("permission denied"), { code: "EACCES" });
        }
        fs.rmSync(target, options);
      });
      try {
        const result = await removeSession();
        expect(result.ok).toBe(false);
        expect(result.error?.message).toBe("permission denied");
        expect(sessionStoredExists("single")).toBe(true);
      } finally {
        vi.mocked(rmSync).mockImplementation(fs.rmSync);
      }
      expect(await removeSession()).toEqual({ ok: true });
    }
  );
});
