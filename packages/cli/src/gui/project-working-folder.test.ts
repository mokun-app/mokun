// The project working folder: one folder every chat of a chat project may
// read and write, overridden by a chat's own choice.
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { createChatProject, getChatProject, listChatProjects } from "./chat-project-admin.js";
import {
  findChatProject,
  rebuildChatProjectIndex,
  saveChatProject,
  writeManifest
} from "./chat-project-index.js";
import { setChatProjectWorkingFolder } from "./chat-project-working-folder.js";
import { grantedFolderRoots } from "./granted-folders.js";
import { chatProjectIpcDeps } from "./ipc-deps-project.js";
import { applyChatWorkingFolder } from "./session-persist.js";
import { knowledgeRootsOf } from "./knowledge-roots.js";
import { effectiveWorkingFolder } from "./project-context.js";
import { moveSessionToProject } from "./session-project-move.js";
import { knowledgeIndexOf } from "./scoped-knowledge-index.js";
import { persistProjectSettingsFor } from "./provider-bootstrap.js";
import {
  createSessionHostFixture,
  GatedGateway,
  type SessionHostFixture
} from "./test-support/session-host-fixture.js";
import { sessionWorkspaceGrants } from "./wire-builtin-tool-executor.js";

const fixtures: SessionHostFixture[] = [];
afterEach(() => {
  for (const fixture of fixtures.splice(0)) fixture.ctx.sessionHost.shutdown();
});

function boot() {
  const fixture = createSessionHostFixture(new GatedGateway(() => ({ content: "ok" })));
  fixtures.push(fixture);
  const { ctx } = fixture;
  (ctx as { isChatMode: boolean }).isChatMode = true;
  (ctx as { configDir: string }).configDir = fs.realpathSync(ctx.configDir);
  (ctx as { refreshWorkspaceSummary: unknown }).refreshWorkspaceSummary = async () => {};
  const alpha = createChatProject(ctx.configDir, { name: "Alpha" });
  const beta = createChatProject(ctx.configDir, { name: "Beta" });
  const folder = fs.realpathSync(makeTempDirSync("project-folder-"));
  const other = fs.realpathSync(makeTempDirSync("chat-folder-"));
  const open = (project: { workspaceRoot: string }) => {
    const opened = ctx.doOpenChatProject({ projectRoot: path.resolve(project.workspaceRoot) });
    if (!opened.success) throw new Error(opened.error);
    const scope = ctx.sessionHost.get(opened.sessionId);
    if (!scope) throw new Error("not live");
    return scope;
  };
  /** The IPC edit the clients call: record, live context and grants. */
  const setFolder = (id: string, value: string | null) =>
    chatProjectIpcDeps(ctx).setChatProjectWorkingFolder({ id, path: value });
  return { ...fixture, alpha, beta, folder, other, open, setFolder };
}

const writeGrants = (
  b: ReturnType<typeof boot>,
  scope: Parameters<typeof sessionWorkspaceGrants>[1]
) =>
  sessionWorkspaceGrants(b.ctx, scope)
    .filter((grant) => grant.origin === "working-folder")
    .map((grant) => ({ path: grant.path, access: grant.access }));

describe("project working folder", { timeout: 60_000 }, () => {
  it("resolves a chat's own folder first, then the project's, else none", () => {
    const b = boot();
    const chat = b.open(b.alpha);
    expect(effectiveWorkingFolder(b.ctx, chat)).toBeNull();

    expect(b.setFolder(b.alpha.id, b.folder).success).toBe(true);
    expect(effectiveWorkingFolder(b.ctx, chat)).toEqual({ path: b.folder, origin: "project" });

    applyChatWorkingFolder(b.ctx, chat, b.other);
    expect(effectiveWorkingFolder(b.ctx, chat)).toEqual({ path: b.other, origin: "chat" });

    applyChatWorkingFolder(b.ctx, chat, null);
    expect(effectiveWorkingFolder(b.ctx, chat)).toEqual({ path: b.folder, origin: "project" });
  });

  it("gives every chat of the project the write grant, and no other project's", () => {
    const b = boot();
    b.setFolder(b.alpha.id, b.folder);
    const first = b.open(b.alpha);
    const created = b.ctx.doCreateSession(true, path.resolve(b.alpha.workspaceRoot));
    const second = b.ctx.sessionHost.get(created.sessionId)!;
    expect(second.sessionId).not.toBe(first.sessionId);
    const betaChat = b.open(b.beta);
    expect(writeGrants(b, first)).toEqual([{ path: b.folder, access: "write" }]);
    expect(writeGrants(b, second)).toEqual([{ path: b.folder, access: "write" }]);
    expect(writeGrants(b, betaChat)).toEqual([]);
  });

  it("keeps a chat's own folder as the grant while it has one", () => {
    const b = boot();
    b.setFolder(b.alpha.id, b.folder);
    const chat = b.open(b.alpha);
    applyChatWorkingFolder(b.ctx, chat, b.other);
    expect(writeGrants(b, chat)).toEqual([{ path: b.other, access: "write" }]);
  });

  it("revokes the grant of every chat at once when the project drops the folder", () => {
    const b = boot();
    b.setFolder(b.alpha.id, b.folder);
    const chat = b.open(b.alpha);
    expect(writeGrants(b, chat)).toHaveLength(1);

    expect(b.setFolder(b.alpha.id, null)).toMatchObject({ success: true, path: null });
    expect(writeGrants(b, chat)).toEqual([]);
    expect(findChatProject(b.ctx.configDir, b.alpha.id)?.workingFolder).toBeUndefined();
  });

  it("never gives an incognito chat the folder", () => {
    const b = boot();
    b.setFolder(b.alpha.id, b.folder);
    const chat = b.open(b.alpha);
    expect(effectiveWorkingFolder(b.ctx, { ...chat, incognito: true })).toBeNull();
  });

  it("hands a moved chat the target project's folder, never the source's", async () => {
    const b = boot();
    const betaFolder = fs.realpathSync(makeTempDirSync("beta-folder-"));
    b.setFolder(b.alpha.id, b.folder);
    b.setFolder(b.beta.id, betaFolder);
    const chat = b.open(b.alpha);
    expect(writeGrants(b, chat)).toEqual([{ path: b.folder, access: "write" }]);
    await b.ctx.agentController.sendComposer("hello");
    b.ctx.saveCurrentSession();

    const moved = moveSessionToProject(b.ctx, { sessionId: chat.sessionId, projectId: b.beta.id });
    expect(moved).toEqual(expect.objectContaining({ success: true }));
    const after = b.ctx.sessionHost.get(chat.sessionId)!;
    expect(writeGrants(b, after)).toEqual([{ path: betaFolder, access: "write" }]);

    b.setFolder(b.beta.id, null);
    expect(writeGrants(b, after)).toEqual([]);
  });

  it("makes the folder a knowledge root only while the project's search switch is on", () => {
    const b = boot();
    b.setFolder(b.alpha.id, b.folder);
    const chat = b.open(b.alpha);
    expect(knowledgeRootsOf(b.ctx, chat)).toContain(b.folder);
    expect(knowledgeIndexOf(b.ctx, chat) !== undefined || !b.ctx.projectKnowledgeIndex).toBe(true);

    persistProjectSettingsFor(b.ctx, path.resolve(b.alpha.workspaceRoot), {
      projectKnowledgeEnabled: false
    });
    expect(knowledgeIndexOf(b.ctx, chat)).toBeUndefined();
  });

  it("offers the folder to MCP servers through the project's live chats", () => {
    const b = boot();
    b.setFolder(b.alpha.id, b.folder);
    b.open(b.alpha);
    const roots = grantedFolderRoots(b.ctx, [path.resolve(b.alpha.workspaceRoot)]);
    expect(roots.map((root) => root.name)).toContain("working folder");
  });

  it("reports the folder on the project row and record, ", () => {
    const b = boot();
    b.setFolder(b.alpha.id, b.folder);
    const row = listChatProjects(b.ctx.configDir).find((p) => p.id === b.alpha.id);
    expect(row?.workingFolder).toMatchObject({ path: b.folder, label: path.basename(b.folder) });
    expect(getChatProject(b.ctx.configDir, b.alpha.id)?.workingFolder?.path).toBe(b.folder);
    expect(listChatProjects(b.ctx.configDir).find((p) => p.id === b.beta.id)?.workingFolder).toBe(
      undefined
    );
  });
});

describe("project working folder record", () => {
  function project() {
    const configDir = fs.realpathSync(makeTempDirSync("pwf-config-"));
    const created = createChatProject(configDir, { name: "Alpha" });
    return { configDir, id: created.id, root: created.workspaceRoot };
  }

  it("round-trips through the index and survives a rebuild of a readable index", () => {
    const { configDir, id } = project();
    const folder = fs.realpathSync(makeTempDirSync("pwf-folder-"));
    expect(setChatProjectWorkingFolder(configDir, id, folder, 5)).toEqual({
      success: true,
      path: folder
    });
    expect(findChatProject(configDir, id)?.workingFolder).toEqual({
      path: folder,
      label: path.basename(folder),
      createdAt: 5
    });
    rebuildChatProjectIndex(configDir);
    expect(findChatProject(configDir, id)?.workingFolder?.path).toBe(folder);
  });

  it("never reads the folder back from the agent-writable manifest", () => {
    const { configDir, id } = project();
    const folder = fs.realpathSync(makeTempDirSync("pwf-folder-"));
    setChatProjectWorkingFolder(configDir, id, folder);
    const record = findChatProject(configDir, id)!;
    expect(
      fs.readFileSync(path.join(record.rootPath, ".mokun-chat-project.json"), "utf8")
    ).not.toContain(folder);
    // The index is lost: the rebuild from manifests grants nothing.
    fs.rmSync(path.join(configDir, "Chat Projects", "index.json"));
    fs.writeFileSync(path.join(configDir, "Chat Projects", "index.json"), "{");
    rebuildChatProjectIndex(configDir);
    expect(findChatProject(configDir, id)?.workingFolder).toBeUndefined();
    // A manifest that names a folder (the agent wrote it) changes nothing either.
    writeManifest({ ...record, workingFolder: { path: folder, label: "x", createdAt: 1 } });
    const manifestPath = path.join(record.rootPath, ".mokun-chat-project.json");
    fs.writeFileSync(
      manifestPath,
      JSON.stringify({
        ...JSON.parse(fs.readFileSync(manifestPath, "utf8")),
        workingFolder: { path: folder }
      })
    );
    rebuildChatProjectIndex(configDir);
    expect(findChatProject(configDir, id)?.workingFolder).toBeUndefined();
  });

  it("refuses what a chat's folder is refused, and more", () => {
    const { configDir, id, root } = project();
    const file = path.join(makeTempDirSync("pwf-file-"), "note.txt");
    fs.writeFileSync(file, "x");
    const refused = (value: string) => setChatProjectWorkingFolder(configDir, id, value);
    expect(refused("/")).toMatchObject({ success: false });
    expect(refused("/etc")).toMatchObject({ success: false });
    expect(refused(path.join(configDir, "missing"))).toMatchObject({
      success: false,
      error: "That path is not an existing folder."
    });
    expect(refused(file)).toMatchObject({ success: false });
    expect(refused(path.join(configDir, "Chat Projects"))).toMatchObject({ success: false });
    expect(refused(configDir)).toMatchObject({ success: false });
    expect(refused(path.dirname(root))).toMatchObject({ success: false });
    expect(refused(root)).toMatchObject({ success: false });
    expect(findChatProject(configDir, id)?.workingFolder).toBeUndefined();
  });

  it("refuses the shared space, a design project and an unknown project", () => {
    const { configDir } = project();
    const folder = fs.realpathSync(makeTempDirSync("pwf-folder-"));
    expect(setChatProjectWorkingFolder(configDir, "default-chat", folder)).toMatchObject({
      success: false
    });
    expect(setChatProjectWorkingFolder(configDir, "nope", folder)).toEqual({
      success: false,
      error: "project not found"
    });
    const designed = createChatProject(configDir, { name: "Page" });
    saveChatProject(configDir, {
      ...findChatProject(configDir, designed.id)!,
      design: { outputType: "deck" }
    });
    expect(setChatProjectWorkingFolder(configDir, designed.id, folder)).toMatchObject({
      success: false
    });
  });
});
