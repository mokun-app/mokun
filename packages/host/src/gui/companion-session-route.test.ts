import { mkdirSync, renameSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IpcRequestError, companionListRow, listSessions, saveSession } from "@mokun/runtime";

import { sessionRoute } from "./companion-session-route.js";
import { phoneFocusCell } from "./focus-cell.js";
import { startPhoneListener } from "./phone-listener.js";
import { companionPathRootsOf, sessionIpcDeps } from "./ipc-deps-session.js";
import { sessionRemovalIpcDeps } from "./ipc-deps-session-removal.js";
import { openBackgroundSession } from "./ipc-session-deps.js";
import { classifyChatSession } from "@mokun/runtime";
import { hashWorkspace } from "@mokun/runtime";
import {
  createSessionHostFixture,
  GatedGateway,
  type SessionHostFixture
} from "./test-support/session-host-fixture.js";

const fixtures: SessionHostFixture[] = [];
afterEach(() => {
  for (const fixture of fixtures.splice(0)) fixture.ctx.sessionHost.shutdown();
  vi.unstubAllEnvs();
});

/**
 * The chat runtime with one code chat (a repo), one chat-project chat and one rootless
 * legacy chat on disk, and the phone's view of it.
 */
function phoneWorld() {
  const fixture = createSessionHostFixture(new GatedGateway(() => ({ content: "ok" })));
  fixtures.push(fixture);
  const { ctx, root: repo } = fixture;
  const chatRoot = path.join(ctx.configDir, "Chat Projects", "Projects", "notes");
  mkdirSync(chatRoot, { recursive: true });
  const message = { role: "user" as const, text: "hello", createdAt: 1 };
  saveSession("code-1", { messages: [message] }, ctx.settings, repo);
  saveSession("chat-1", { messages: [message] }, ctx.settings, chatRoot);
  (ctx as { isChatMode: boolean }).isChatMode = true;
  return { ctx, repo, chatRoot, phone: phoneFocusCell(ctx) };
}

describe("classifyChatSession", () => {
  it("names a repo session by workspace hash and repo name", () => {
    const { ctx, repo } = phoneWorld();
    expect(classifyChatSession(repo, ctx.configDir)).toEqual({
      kind: "code",
      projectId: hashWorkspace(repo),
      projectName: "repo"
    });
    const generic = path.join(ctx.configDir, "Chat Workspace");
    mkdirSync(generic, { recursive: true });
    expect(classifyChatSession(generic, ctx.configDir).kind).toBe("chat");
  });
});

describe("sessionRoute", () => {
  it("routes a repo chat to its code runtime, a chat project's and an unknown id to the chat runtime", () => {
    const { ctx } = phoneWorld();
    expect(sessionRoute(ctx, "code-1")).toBe("code");
    expect(sessionRoute(ctx, "chat-1")).toBe("chat");
    expect(sessionRoute(ctx, "brand-new")).toBe("chat");
  });
});

describe("the chat runtime's phone view opens no code conversation", () => {
  const refused = (fn: () => unknown) => {
    try {
      fn();
    } catch (error) {
      expect(error).toBeInstanceOf(IpcRequestError);
      expect((error as IpcRequestError).status).toBe(403);
      return;
    }
    throw new Error("expected a refusal");
  };

  it("refuses every opening route and leaves both focuses where they were", () => {
    const { ctx, phone } = phoneWorld();
    const focused = ctx.sessionId;
    const shown = phone.sessionId();
    refused(() => openBackgroundSession(ctx, "code-1", phone));
    refused(() => sessionIpcDeps(ctx, {} as never, phone).loadSession("code-1"));
    refused(() => sessionIpcDeps(ctx, {} as never, phone).switchSession("code-1"));
    refused(() => void sessionRemovalIpcDeps(ctx, phone).deleteSession("code-1"));
    expect(ctx.sessionHost.get("code-1")).toBeUndefined();
    expect(ctx.sessionId).toBe(focused);
    expect(phone.sessionId()).toBe(shown);
  });

  it("opens a chat project's conversation in the phone's view only", () => {
    const { ctx, phone } = phoneWorld();
    const focused = ctx.sessionId;
    sessionIpcDeps(ctx, {} as never, phone).switchSession("chat-1");
    expect(phone.sessionId()).toBe("chat-1");
    expect(ctx.sessionId).toBe(focused);
  });

  it("starts a new chat in the phone's view, never the window's", () => {
    const { ctx, phone, chatRoot } = phoneWorld();
    const focused = ctx.sessionId;
    const created = sessionIpcDeps(ctx, {} as never, phone).createSession({
      workspaceRoot: chatRoot,
      incognito: true
    }) as { sessionId: string };
    expect(phone.sessionId()).toBe(created.sessionId);
    expect(ctx.sessionId).toBe(focused);
    const scope = ctx.sessionHost.get(created.sessionId);
    expect(scope?.incognito).toBe(true);
    expect(scope?.workspaceOverride).toBe(chatRoot);
  });
});

describe("companion list rows", () => {
  it("list a code chat by repo and branch, with no Mac path anywhere on the row", () => {
    const { ctx, repo, phone } = phoneWorld();
    const rows = sessionIpcDeps(ctx, {} as never, phone).listSessions() as unknown as Array<
      Record<string, unknown> & { id: string }
    >;
    const code = rows.find((row) => row.id === "code-1");
    expect(code).toMatchObject({
      kind: "code",
      projectName: "repo",
      projectId: hashWorkspace(repo)
    });
    expect(code).not.toHaveProperty("workspaceRoot");
    expect(code).not.toHaveProperty("worktreePath");
    expect(JSON.stringify(code)).not.toContain(repo);
    // The chat project's row keeps the folder the phone addresses the project by.
    expect(rows.find((row) => row.id === "chat-1")).toMatchObject({ kind: "chat" });
  });

  it("drops a worktree path and keeps a branch as display", () => {
    const { ctx } = phoneWorld();
    const row = companionListRow(
      {
        id: "x",
        updatedAt: 1,
        messageCount: 2,
        workspaceRoot: "/Volumes/dev/acme",
        worktreePath: "/Volumes/dev/acme-tree",
        gitBranch: "feature/cart"
      },
      classifyChatSession("/Volumes/dev/acme", ctx.configDir),
      {}
    );
    expect(row).toMatchObject({ kind: "code", projectName: "acme", gitBranch: "feature/cart" });
    expect(JSON.stringify(row)).not.toContain("/Volumes");
  });

  it("hides a rootless legacy chat that is not the focused one", () => {
    const { ctx, phone } = phoneWorld();
    saveSession(
      "legacy-1",
      { messages: [{ role: "user", text: "old", createdAt: 1 }] },
      ctx.settings
    );
    const ids = (
      sessionIpcDeps(ctx, {} as never, phone).listSessions() as unknown as Array<{ id: string }>
    ).map((row) => row.id);
    expect(ids).not.toContain("legacy-1");
  });

  it("names the chats that exist although the list leaves them out", () => {
    const { ctx, phone, chatRoot } = phoneWorld();
    saveSession("empty-1", { messages: [] }, ctx.settings, chatRoot);
    const deps = sessionIpcDeps(ctx, {} as never, phone);
    const rows = deps.listSessions() as unknown as Array<{ id: string }>;
    const unlisted = deps.unlistedSessionIds(rows) ?? [];
    expect(rows.map((row) => row.id)).not.toContain("empty-1");
    expect(unlisted).toContain("empty-1");
    expect(unlisted).not.toContain("chat-1");
    expect(unlisted).not.toContain("deleted-chat");
    expect(sessionIpcDeps(ctx, {} as never).unlistedSessionIds(rows)).toBeUndefined();
  });

  it("hides a chat recorded inside Mokun's own data folder unless it is focused", () => {
    const { ctx, phone } = phoneWorld();
    const scratch = path.join(ctx.configDir, "scratch");
    mkdirSync(scratch);
    saveSession(
      "scratch-1",
      { messages: [{ role: "user", text: "old", createdAt: 1 }] },
      ctx.settings,
      scratch
    );
    const ids = (
      sessionIpcDeps(ctx, {} as never, phone).listSessions() as unknown as Array<{ id: string }>
    ).map((row) => row.id);
    expect(ids).toContain("code-1");
    expect(ids).not.toContain("scratch-1");
  });
});

describe("companionPathRootsOf", () => {
  it("names the repo of a stored code chat, the runtime's folders and the home", () => {
    const { ctx, repo } = phoneWorld();
    const known = companionPathRootsOf(ctx, "code-1");
    expect(known.roots).toEqual(expect.arrayContaining([repo, ctx.configDir]));
    expect(known.home).toBeTruthy();
  });
});

describe("a phone and a chat id the computer does not have", () => {
  const gone = (fn: () => unknown, id: string) =>
    expect(fn).toThrow(
      expect.objectContaining({
        status: 404,
        message: `Session ${id} is not open in this runtime`
      }) as Error
    );
  const live = (ctx: SessionHostFixture["ctx"]) =>
    ctx.sessionHost.liveScopes().map((scope) => scope.sessionId);

  it("opens nothing and creates nothing", () => {
    const { ctx, phone } = phoneWorld();
    const shown = phone.sessionId();
    const before = live(ctx);
    const deps = sessionIpcDeps(ctx, {} as never, phone);
    for (const id of ["deleted-chat", "never-there"]) {
      gone(() => deps.switchSession(id), id);
      gone(() => deps.loadSession(id), id);
      expect(openBackgroundSession(ctx, id, phone)).toBeNull();
    }
    expect(live(ctx)).toEqual(before);
    expect(phone.sessionId()).toBe(shown);
    expect(listSessions().map((meta) => meta.id)).not.toContain("deleted-chat");
  });

  it("still opens a new chat it started and one that is not saved yet", () => {
    const { ctx, phone, chatRoot } = phoneWorld();
    const deps = sessionIpcDeps(ctx, {} as never, phone);
    const created = deps.createSession({ workspaceRoot: chatRoot }) as { sessionId: string };
    deps.switchSession("chat-1");
    deps.switchSession(created.sessionId);
    expect(phone.sessionId()).toBe(created.sessionId);
  });

  it("leaves the Mac window's own switching as it was", () => {
    const { ctx } = phoneWorld();
    sessionIpcDeps(ctx, {} as never).switchSession("window-shell");
    expect(ctx.sessionId).toBe("window-shell");
  });
});

/** A repo on a volume this computer does not have mounted, as this OS would place it. */
const UNMOUNTED_REPO =
  process.platform === "win32"
    ? "Q:\\invented\\acme"
    : process.platform === "darwin"
      ? "/Volumes/mokun-invented-drive/acme"
      : "/mnt/mokun-invented-drive/acme";

describe("the phone's list while a repo folder is missing", () => {
  it("keeps the chat of an unmounted volume, marked unavailable, and drops a deleted repo's", async () => {
    const { ctx, repo } = phoneWorld();
    const message = { role: "user" as const, text: "hello", createdAt: 1 };
    saveSession("away-1", { messages: [message] }, ctx.settings, UNMOUNTED_REPO);
    const listener = await startPhoneListener(ctx, { startProviderProbes: () => {} });
    try {
      const list = async (): Promise<Array<{ id: string; unavailable?: boolean }>> => {
        const res = await fetch(`http://127.0.0.1:${listener.port}/api/action`, {
          method: "POST",
          headers: { "x-mokun-token": listener.token },
          body: JSON.stringify({ id: "r1", method: "listSessions", params: {} })
        });
        const body = (await res.json()) as { result: { sessions: Array<{ id: string }> } };
        return body.result.sessions;
      };
      const row = async (id: string) => (await list()).find((entry) => entry.id === id);
      expect(await row("away-1")).toMatchObject({ unavailable: true, kind: "code" });
      expect(await row("code-1")).not.toHaveProperty("unavailable");
      expect(await row("chat-1")).not.toHaveProperty("unavailable");
      renameSync(repo, `${repo}-moved`);
      expect(await row("code-1")).toBeUndefined();
      expect(await row("away-1")).toBeDefined();
    } finally {
      listener.stop();
    }
  });
});
