// Chats of projects that no longer exist: deleting a project removes its chats,
// a deleted project's leftovers are purged, an unrecorded project's are listed
// as chats without a project and kept.
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { listSessions, readSession, saveSession, type TurnFidelityPlane } from "@mokun/runtime";

import { createChatProject } from "./chat-project-admin.js";
import {
  ensureChatProjectIndex,
  readChatProjectIndex,
  SHARED_CHAT_PROJECT_ID
} from "./chat-project-index.js";
import { sessionIpcDeps } from "./ipc-deps-session.js";
import { sessionRemovalIpcDeps } from "./ipc-deps-session-removal.js";
import { purgeOrphanProjectChats } from "./orphan-project-chats.js";
import {
  createSessionHostFixture,
  GatedGateway,
  type SessionHostFixture
} from "./test-support/session-host-fixture.js";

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
  ensureChatProjectIndex(ctx.configDir);
  (ctx as { memoryService: unknown }).memoryService = { deleteWorkspaceMemories: () => 0 };
  return ctx;
}

type Ctx = ReturnType<typeof boot>;

function store(ctx: Ctx, id: string, root: string): void {
  saveSession(id, { messages: [{ role: "user", text: "hi", createdAt: 1 }] }, ctx.settings, root);
}

/** The index of an older version: the project is gone from `projects` and its id is recorded as deleted. */
function recordDeleted(ctx: Ctx, id: string): void {
  const file = path.join(ctx.configDir, "Chat Projects", "index.json");
  const index = readChatProjectIndex(ctx.configDir);
  fs.writeFileSync(file, JSON.stringify({ ...index, deletedProjectIds: [id] }));
}

function listedAll(ctx: Ctx) {
  const deps = sessionIpcDeps(ctx, {} as TurnFidelityPlane);
  return deps.listSessions({ scope: "all" }) as unknown as Array<{
    id: string;
    projectId: string;
    projectName: string;
  }>;
}

const gone = (ctx: Ctx, id: string) => path.join(ctx.configDir, "Chat Projects", "Projects", id);

describe("orphaned project chats", () => {
  it("deleting a project removes its chats and records the id as deleted", async () => {
    const ctx = boot();
    const project = createChatProject(ctx.configDir, { name: "Garden" });
    const root = path.resolve(project.workspaceRoot);
    store(ctx, "chat-in-garden", root);
    store(ctx, "chat-elsewhere", ctx.workspaceRoot);

    const result = await sessionRemovalIpcDeps(ctx).deleteProject({
      workspaceRoot: root,
      projectId: project.id
    });

    expect(result.deletedSessionIds).toEqual(["chat-in-garden"]);
    expect(readSession("chat-in-garden")).toBeNull();
    expect(readSession("chat-elsewhere")).not.toBeNull();
    expect(readChatProjectIndex(ctx.configDir).deletedProjectIds).toEqual([project.id]);
  });

  it("purges the chats of a deleted project's missing folder and keeps the rest", async () => {
    const ctx = boot();
    recordDeleted(ctx, "old-trip-1a2b3c");
    store(ctx, "left-over", gone(ctx, "old-trip-1a2b3c"));
    store(ctx, "never-recorded", gone(ctx, "unknown-4d5e6f"));
    store(ctx, "shared", ctx.workspaceRoot);

    const removed = await purgeOrphanProjectChats(ctx);

    expect(removed).toEqual(["left-over"]);
    expect(readSession("left-over")).toBeNull();
    expect(readSession("never-recorded")).not.toBeNull();
    expect(readSession("shared")).not.toBeNull();
  });

  it("lists the chats of an unrecorded missing project as chats without a project", () => {
    const ctx = boot();
    store(ctx, "never-recorded", gone(ctx, "unknown-4d5e6f"));

    const row = listedAll(ctx).find((s) => s.id === "never-recorded");

    expect(row).toMatchObject({ projectId: SHARED_CHAT_PROJECT_ID, projectName: "Mokun Chat" });
  });

  it("keeps the project of a chat whose project still exists", () => {
    const ctx = boot();
    const project = createChatProject(ctx.configDir, { name: "Garden" });
    store(ctx, "chat-in-garden", path.resolve(project.workspaceRoot));

    expect(listedAll(ctx).find((s) => s.id === "chat-in-garden")?.projectId).toBe(project.id);
  });

  it("never purges a chat that is open in the runtime", async () => {
    const ctx = boot();
    recordDeleted(ctx, "old-trip-1a2b3c");
    const open = ctx.sessionId;
    saveSession(
      open,
      { messages: [{ role: "user", text: "hi", createdAt: 1 }] },
      ctx.settings,
      gone(ctx, "old-trip-1a2b3c")
    );

    expect(await purgeOrphanProjectChats(ctx)).toEqual([]);
    expect(listSessions().some((s) => s.id === open)).toBe(true);
  });

  it("deleting a recorded-deleted project again succeeds and purges; an unrecorded one is refused", async () => {
    const ctx = boot();
    recordDeleted(ctx, "old-trip-1a2b3c");
    store(ctx, "left-over", gone(ctx, "old-trip-1a2b3c"));
    const deps = sessionRemovalIpcDeps(ctx);

    const again = await deps.deleteProject({
      workspaceRoot: gone(ctx, "old-trip-1a2b3c"),
      projectId: "old-trip-1a2b3c"
    });

    expect(again).toEqual({ deletedSessionIds: ["left-over"] });
    await expect(
      deps.deleteProject({ workspaceRoot: gone(ctx, "unknown-4d5e6f") })
    ).rejects.toThrow();
  });
});
