// Moving a chat to another chat project: files, record, grants, memories, focus.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MemoryService,
  keepChatArtifact,
  readSession,
  updateSessionRecord,
  type ChatCompletionRequest
} from "@mokun/runtime";

import { makeTempDirSync } from "@mokun/core/test-support";

import { createChatProject } from "./chat-project-admin.js";
import { hashWorkspace } from "./lockfile.js";
import { projectRootOf } from "./project-context.js";
import { persistProjectSettingsFor, projectSettingsFor } from "./provider-bootstrap.js";
import { moveSessionToProject, type MoveFileOps } from "./session-project-move.js";
import {
  createSessionHostFixture,
  GatedGateway,
  userText,
  type ScriptedReply,
  type SessionHostFixture
} from "./test-support/session-host-fixture.js";
import { sessionWorkspaceGrants } from "./wire-builtin-tool-executor.js";

vi.mock("@mokun/runtime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@mokun/runtime")>();
  return { ...actual, updateSessionRecord: vi.fn(actual.updateSessionRecord) };
});

const fixtures: SessionHostFixture[] = [];
afterEach(() => {
  for (const fixture of fixtures.splice(0)) fixture.ctx.sessionHost.shutdown();
  vi.unstubAllEnvs();
});

/** A request creates `alpha.txt` or `beta.txt` (the newest name asked for) in the chat; the second pass answers. */
const writer = (request: ChatCompletionRequest): ScriptedReply => {
  if (request.messages.at(-1)?.role === "tool") return { content: "done" };
  const name = [...userText(request).matchAll(/(alpha|beta)/g)].at(-1)?.[1] ?? "note";
  return { toolCall: { name: "workspace_create", args: { path: `${name}.txt`, content: name } } };
};

function boot() {
  const fixture = createSessionHostFixture(new GatedGateway(writer));
  fixtures.push(fixture);
  const { ctx } = fixture;
  (ctx as { isChatMode: boolean }).isChatMode = true;
  // Records hold real paths; a temp dir under a link would make the two spellings differ.
  (ctx as { configDir: string }).configDir = fs.realpathSync(ctx.configDir);
  const alpha = createChatProject(ctx.configDir, { name: "Alpha" });
  const beta = createChatProject(ctx.configDir, { name: "Beta" });
  const alphaRoot = path.resolve(alpha.workspaceRoot);
  const betaRoot = path.resolve(beta.workspaceRoot);
  const opened = ctx.doOpenChatProject({ projectRoot: alphaRoot });
  if (!opened.success) throw new Error(opened.error);
  return { ...fixture, alpha, beta, alphaRoot, betaRoot, sessionId: opened.sessionId };
}

type Booted = ReturnType<typeof boot>;

/** The chat writes `alpha.txt` into its folder; a library file stays with the project. */
async function chatWithFiles(b: Booted): Promise<string> {
  await b.ctx.agentController.sendComposer("alpha task");
  b.ctx.saveCurrentSession();
  fs.mkdirSync(path.join(b.alphaRoot, "library"), { recursive: true });
  fs.writeFileSync(path.join(b.alphaRoot, "library", "keep.md"), "kept");
  return path.join(b.alphaRoot, "chats", b.sessionId);
}

function move(b: Booted, projectId: string, extra: { copyMemories?: boolean } = {}) {
  return moveSessionToProject(b.ctx, { sessionId: b.sessionId, projectId, ...extra });
}

describe("moveSessionToProject", { timeout: 60_000 }, () => {
  it("moves the chat's files and record and leaves the project's own files", async () => {
    const b = boot();
    const oldTree = await chatWithFiles(b);
    persistProjectSettingsFor(b.ctx, b.betaRoot, { mcpEnabled: false });

    const result = move(b, b.beta.id);

    const newTree = path.join(b.betaRoot, "chats", b.sessionId);
    expect(result).toMatchObject({
      success: true,
      projectId: b.beta.id,
      movedFiles: true,
      droppedFolders: []
    });
    expect(fs.existsSync(oldTree)).toBe(false);
    expect(fs.readFileSync(path.join(newTree, "artifacts", "alpha.txt"), "utf8")).toBe("alpha");
    expect(fs.existsSync(path.join(newTree, ".mokun"))).toBe(true);
    expect(fs.readFileSync(path.join(b.alphaRoot, "library", "keep.md"), "utf8")).toBe("kept");
    const record = readSession(b.sessionId);
    expect(fs.realpathSync(record!.workspaceRoot!)).toBe(fs.realpathSync(b.betaRoot));
    expect(record?.projectName).toBe(path.basename(b.betaRoot));
    // Focused before, focused again, and now a chat of the target project.
    expect(b.ctx.sessionId).toBe(b.sessionId);
    const scope = b.ctx.sessionHost.focused;
    expect(fs.realpathSync(projectRootOf(b.ctx, scope))).toBe(fs.realpathSync(b.betaRoot));
    expect(projectSettingsFor(b.ctx, projectRootOf(b.ctx, scope)).mcpEnabled).toBe(false);
    for (const grant of sessionWorkspaceGrants(b.ctx, scope)) {
      expect(grant.path.startsWith(b.alphaRoot)).toBe(false);
    }
    await b.ctx.agentController.sendComposer("beta task");
    expect(fs.existsSync(path.join(newTree, "artifacts", "beta.txt"))).toBe(true);
  });

  it("leaves the files the chat kept with the source project and drops its record of them", async () => {
    const b = boot();
    const oldTree = await chatWithFiles(b);
    vi.stubEnv("HOME", makeTempDirSync("move-home-"));
    keepChatArtifact(b.alphaRoot, b.sessionId, "artifacts/alpha.txt");
    expect(fs.existsSync(path.join(oldTree, ".mokun", "kept.json"))).toBe(true);

    const result = move(b, b.beta.id);

    const newTree = path.join(b.betaRoot, "chats", b.sessionId);
    expect(result).toMatchObject({
      success: true,
      droppedFolders: [],
      keptFilesLeft: ["library/alpha"]
    });
    expect(fs.readFileSync(path.join(b.alphaRoot, "library", "alpha", "alpha.txt"), "utf8")).toBe(
      "alpha"
    );
    expect(fs.existsSync(path.join(newTree, ".mokun", "kept.json"))).toBe(false);
    expect(fs.existsSync(path.join(newTree, "artifacts", "alpha.txt"))).toBe(false);
  });

  it("moves to the shared space and back", async () => {
    const b = boot();
    const oldTree = await chatWithFiles(b);
    expect(move(b, "default-chat")).toMatchObject({ success: true, projectId: "default-chat" });
    const shared = path.join(b.ctx.configDir, "Chat Workspace", "chats", b.sessionId);
    expect(fs.existsSync(path.join(shared, "artifacts", "alpha.txt"))).toBe(true);
    expect(fs.existsSync(oldTree)).toBe(false);
    expect(move(b, b.alpha.id)).toMatchObject({ success: true, projectId: b.alpha.id });
    expect(fs.existsSync(path.join(oldTree, "artifacts", "alpha.txt"))).toBe(true);
    expect(fs.existsSync(shared)).toBe(false);
  });

  it("does not know an empty chat: it has no record to move", () => {
    const b = boot();
    expect(move(b, b.beta.id)).toMatchObject({ success: false, code: "session_not_found" });
  });

  it("refuses what the product forbids and changes nothing", async () => {
    const b = boot();
    const tree = await chatWithFiles(b);
    expect(move(b, b.alpha.id)).toMatchObject({ success: false, code: "same_project" });
    expect(move(b, "no-such-project")).toMatchObject({ success: false, code: "project_not_found" });
    expect(
      moveSessionToProject(b.ctx, {
        sessionId: "00000000-0000-4000-8000-000000000000",
        projectId: b.beta.id
      })
    ).toMatchObject({ success: false, code: "session_not_found" });
    const design = createChatProject(b.ctx.configDir, {
      name: "Deck",
      design: { outputType: "deck" }
    });
    expect(move(b, design.id)).toMatchObject({ success: false, code: "design_project" });

    const scope = b.ctx.sessionHost.focused;
    scope.store.setState((prev) => ({ ...prev, pendingUserInput: { id: "q" } as never }));
    expect(move(b, b.beta.id)).toMatchObject({ success: false, code: "session_waiting" });
    scope.store.setState((prev) => ({ ...prev, pendingUserInput: undefined as never }));
    scope.store.setState((prev) => ({ ...prev, generating: true }));
    expect(move(b, b.beta.id)).toMatchObject({ success: false, code: "session_running" });
    scope.store.setState((prev) => ({ ...prev, generating: false }));

    fs.mkdirSync(path.join(b.betaRoot, "chats", b.sessionId), { recursive: true });
    expect(move(b, b.beta.id)).toMatchObject({ success: false, code: "target_exists" });
    expect(fs.existsSync(path.join(tree, "artifacts", "alpha.txt"))).toBe(true);
    expect(b.ctx.sessionId).toBe(b.sessionId);
  });

  it("refuses an incognito chat, a design chat and a chat of the code runtime", () => {
    const b = boot();
    const incognito = b.ctx.doCreateSession(false, undefined, { incognito: true });
    expect(
      moveSessionToProject(b.ctx, { sessionId: incognito.sessionId, projectId: b.beta.id })
    ).toMatchObject({ success: false, code: "session_incognito" });
    (b.ctx as { isChatMode: boolean }).isChatMode = false;
    expect(move(b, b.beta.id)).toMatchObject({ success: false, code: "unavailable" });
  });

  it("refuses a chat of a design project", async () => {
    const b = boot();
    const design = createChatProject(b.ctx.configDir, {
      name: "Deck",
      design: { outputType: "deck" }
    });
    const opened = b.ctx.doOpenChatProject({ projectRoot: path.resolve(design.workspaceRoot) });
    if (!opened.success) throw new Error(opened.error);
    await b.ctx.agentController.sendComposer("alpha task");
    expect(
      moveSessionToProject(b.ctx, { sessionId: opened.sessionId, projectId: b.beta.id })
    ).toMatchObject({ success: false, code: "design_project" });
  });

  it("copies across volumes and removes the source only after the record moved", async () => {
    const b = boot();
    const oldTree = await chatWithFiles(b);
    const ops: MoveFileOps = {
      rename: (from, to) => {
        if (from === oldTree) throw Object.assign(new Error("cross-device"), { code: "EXDEV" });
        fs.renameSync(from, to);
      },
      copyTree: (from, to) => fs.cpSync(from, to, { recursive: true }),
      remove: (target) => fs.rmSync(target, { recursive: true, force: true })
    };
    const result = moveSessionToProject(
      b.ctx,
      { sessionId: b.sessionId, projectId: b.beta.id },
      ops
    );
    expect(result).toMatchObject({ success: true, movedFiles: true });
    expect(fs.existsSync(oldTree)).toBe(false);
    expect(
      fs.existsSync(path.join(b.betaRoot, "chats", b.sessionId, "artifacts", "alpha.txt"))
    ).toBe(true);
    expect(fs.readdirSync(path.join(b.betaRoot, "chats"))).toEqual([b.sessionId]);
  });

  it("leaves the chat where it was when the copy fails half way", async () => {
    const b = boot();
    const oldTree = await chatWithFiles(b);
    const ops: MoveFileOps = {
      rename: () => {
        throw Object.assign(new Error("cross-device"), { code: "EXDEV" });
      },
      copyTree: (from, to) => {
        fs.mkdirSync(path.join(to, "artifacts"), { recursive: true });
        fs.copyFileSync(
          path.join(from, "artifacts", "alpha.txt"),
          path.join(to, "artifacts", "alpha.txt")
        );
        throw new Error("disk full");
      },
      remove: (target) => fs.rmSync(target, { recursive: true, force: true })
    };
    const result = moveSessionToProject(
      b.ctx,
      { sessionId: b.sessionId, projectId: b.beta.id },
      ops
    );
    expect(result).toMatchObject({ success: false, code: "move_failed", error: "disk full" });
    expect(fs.readFileSync(path.join(oldTree, "artifacts", "alpha.txt"), "utf8")).toBe("alpha");
    expect(fs.readdirSync(path.join(b.betaRoot, "chats"))).toEqual([]);
    expect(fs.realpathSync(readSession(b.sessionId)!.workspaceRoot!)).toBe(
      fs.realpathSync(b.alphaRoot)
    );
    expect(b.ctx.sessionId).toBe(b.sessionId);
    expect(fs.realpathSync(projectRootOf(b.ctx, b.ctx.sessionHost.focused))).toBe(
      fs.realpathSync(b.alphaRoot)
    );
  });

  it("puts the files back when the record cannot be committed", async () => {
    const b = boot();
    const oldTree = await chatWithFiles(b);
    vi.mocked(updateSessionRecord).mockImplementationOnce(() => false);

    const result = move(b, b.beta.id);

    expect(result).toMatchObject({ success: false, code: "move_failed" });
    expect(fs.existsSync(path.join(oldTree, "artifacts", "alpha.txt"))).toBe(true);
    expect(fs.readdirSync(path.join(b.betaRoot, "chats"))).toEqual([]);
    expect(fs.realpathSync(readSession(b.sessionId)!.workspaceRoot!)).toBe(
      fs.realpathSync(b.alphaRoot)
    );
    expect(b.ctx.sessionId).toBe(b.sessionId);
  });

  describe("the chat's working folder", () => {
    async function moveWithFolder(b: Booted, folderOf: (oldTree: string) => string) {
      const oldTree = await chatWithFiles(b);
      const folder = folderOf(oldTree);
      fs.mkdirSync(folder, { recursive: true });
      b.ctx.sessionHost.focused.workingFolder = folder;
      return { folder, result: move(b, b.beta.id) };
    }

    it("stays when it lies outside every project", async () => {
      const b = boot();
      const { folder, result } = await moveWithFolder(b, () =>
        path.join(b.ctx.configDir, "somewhere-else")
      );
      expect(result).toMatchObject({ success: true, droppedFolders: [] });
      expect(readSession(b.sessionId)?.workingFolder).toBe(folder);
      expect(b.ctx.sessionHost.focused.workingFolder).toBe(folder);
    });

    it("is dropped, and asked again, when it points into the source project", async () => {
      const b = boot();
      const { folder, result } = await moveWithFolder(b, () => path.join(b.alphaRoot, "library"));
      expect(result).toMatchObject({ success: true, droppedFolders: [folder] });
      expect(readSession(b.sessionId)?.workingFolder).toBeUndefined();
      expect(b.ctx.sessionHost.focused.workingFolder).toBeNull();
    });

    it("follows the chat when it lies inside the chat's own folder", async () => {
      const b = boot();
      const { result } = await moveWithFolder(b, (tree) => path.join(tree, "artifacts"));
      expect(result).toMatchObject({ success: true, droppedFolders: [] });
      const moved = path.join(b.betaRoot, "chats", b.sessionId, "artifacts");
      expect(fs.realpathSync(readSession(b.sessionId)!.workingFolder!)).toBe(
        fs.realpathSync(moved)
      );
    });
  });

  it("follows the absolute paths a transcript holds into the chat's folder", async () => {
    const b = boot();
    const oldTree = await chatWithFiles(b);
    // Another chat takes focus; the first one is saved and released.
    b.ctx.doOpenChatProject({ projectRoot: b.betaRoot });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(b.ctx.sessionHost.get(b.sessionId)).toBeUndefined();
    const focusedBefore = b.ctx.sessionId;
    const upload = path.join(oldTree, "uploads", "scan.png");
    updateSessionRecord(b.sessionId, (data) => {
      data.messages[0] = { ...data.messages[0]!, attachmentPaths: [upload] };
      const answer = data.messages[data.messages.length - 1]!;
      answer.text = `see ${pathToFileURL(path.join(oldTree, "artifacts", "alpha.txt")).href}#L1`;
      return true;
    });

    expect(move(b, b.beta.id)).toMatchObject({ success: true });

    const newTree = path.join(b.betaRoot, "chats", b.sessionId);
    const messages = readSession(b.sessionId)!.messages;
    expect(messages[0]?.attachmentPaths).toEqual([
      path.join(fs.realpathSync(newTree), "uploads", "scan.png")
    ]);
    expect(messages[messages.length - 1]?.text).toContain(
      pathToFileURL(path.join(fs.realpathSync(newTree), "artifacts", "alpha.txt")).pathname
    );
    // A chat that was not on screen stays off screen.
    expect(b.ctx.sessionId).toBe(focusedBefore);
  });

  it("copies the memories this chat wrote, and only those", async () => {
    const b = boot();
    await chatWithFiles(b);
    const service = new MemoryService({ dbPath: path.join(b.ctx.configDir, "memories.db") });
    b.ctx.memoryService = service;
    const sourceHash = hashWorkspace(b.alphaRoot);
    const remember = (sessionId: string, topic: string, extra = {}) =>
      service.create({
        workspaceHash: sourceHash,
        sessionId,
        category: "fact",
        topic,
        content: `${topic} is settled`,
        ...extra
      });
    const since = new Date(2026, 2, 1).getTime();
    remember(b.sessionId, "release cadence", { validFrom: since, fromOutsideContent: true });
    remember("11111111-1111-4111-8111-111111111111", "another chat's fact");

    const result = move(b, b.beta.id, { copyMemories: true });

    expect(result).toMatchObject({ success: true, memoriesCopied: 1 });
    const copied = service.getStore().list({ workspaceHash: hashWorkspace(b.betaRoot) });
    expect(copied.map((memory) => memory.topic)).toEqual(["release cadence"]);
    // The copy keeps the day the fact began to hold and where its text came from.
    expect(copied[0]).toMatchObject({ validFrom: since, fromOutsideContent: true });
    expect(service.getStore().list({ workspaceHash: sourceHash })).toHaveLength(2);
  });
});
