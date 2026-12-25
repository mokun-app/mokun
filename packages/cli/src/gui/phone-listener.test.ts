import { mkdirSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadSession, saveSession, type ChatCompletionRequest } from "@mokun/runtime";

import {
  phoneView,
  servesPhone,
  startPhoneListener,
  withPhoneListener,
  type PhoneListener
} from "./phone-listener.js";
import { phoneFocusCell } from "./focus-cell.js";
import { hashWorkspace } from "@mokun/runtime";
import {
  createSessionHostFixture,
  GatedGateway,
  type ScriptedReply,
  type SessionHostFixture
} from "./test-support/session-host-fixture.js";

const fixtures: SessionHostFixture[] = [];
const listeners: PhoneListener[] = [];
afterEach(() => {
  for (const listener of listeners.splice(0)) listener.stop();
  for (const fixture of fixtures.splice(0)) fixture.ctx.sessionHost.shutdown();
  vi.unstubAllEnvs();
});

const echo = (request: ChatCompletionRequest): ScriptedReply => ({
  content: `reply to ${JSON.stringify(request.messages).match(/(alpha|beta)/)?.[1] ?? "?"}`
});

async function boot(mode: "chat" | "code" = "code") {
  const fixture = createSessionHostFixture(new GatedGateway(echo));
  fixtures.push(fixture);
  const { ctx, root } = fixture;
  (ctx as { workspaceHash: string }).workspaceHash = hashWorkspace(root);
  if (mode === "chat") Object.assign(ctx, { isChatMode: true, guiMode: "chat" });
  const listener = await startPhoneListener(ctx, { startProviderProbes: () => {} });
  listeners.push(listener);
  const call = async (method: string, params: unknown = {}) => {
    const response = await fetch(`http://127.0.0.1:${listener.port}/api/action`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Mokun-Token": listener.token },
      body: JSON.stringify({ id: "r", method, params })
    });
    return (await response.json()) as {
      result?: Record<string, unknown>;
      error?: { message: string };
    };
  };
  const state = async () => {
    const response = await fetch(`http://127.0.0.1:${listener.port}/api/state`, {
      headers: { "X-Mokun-Token": listener.token }
    });
    return (await response.json()) as Record<string, unknown>;
  };
  return { fixture, ctx, root, listener, call, state };
}

/** A saved conversation of `root`, with one user turn. */
function saveChat(fixture: SessionHostFixture, id: string, root: string, text: string): void {
  saveSession(id, { messages: [{ role: "user", text, createdAt: 1 }] }, fixture.ctx.settings, root);
}

describe("code runtime phone listener", { timeout: 60_000 }, () => {
  it("shows the phone's chat without moving the Mac window's focus", async () => {
    const { fixture, ctx, root, call, state } = await boot();
    const windowChat = ctx.sessionId;
    saveChat(fixture, "phone-chat", root, "hello alpha");
    const activeBefore = ctx.settings.activeSessionId;
    expect((await call("switchSession", { id: "phone-chat" })).error).toBeUndefined();
    expect((await call("loadSession", { id: "phone-chat" })).error).toBeUndefined();
    expect(ctx.sessionId).toBe(windowChat);
    expect(ctx.settings.activeSessionId).toBe(activeBefore);
    expect((await state()).sessionId).toBe("phone-chat");
    // Held live for the phone while the window shows another chat.
    expect(ctx.sessionHost.get("phone-chat")).toBeDefined();
  });

  it("sends into the phone's chat and leaves the window's chat untouched", async () => {
    const { fixture, ctx, root, call } = await boot();
    const windowChat = ctx.sessionId;
    saveChat(fixture, "phone-chat", root, "hello alpha");
    await call("switchSession", { id: "phone-chat" });
    expect((await call("sendMessage", { text: "alpha question" })).error).toBeUndefined();
    for (let i = 0; i < 1_000; i++) {
      const messages = ctx.sessionHost.get("phone-chat")?.store.getState().messages ?? [];
      if (messages.some((m) => m.text === "reply to alpha")) break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    const phoneTexts = ctx.sessionHost
      .get("phone-chat")
      ?.store.getState()
      .messages.map((m) => m.text);
    expect(phoneTexts).toContain("reply to alpha");
    expect(ctx.sessionId).toBe(windowChat);
    expect(ctx.sessionHost.get(windowChat)?.store.getState().messages).toEqual([]);
  });

  it("reads the phone's chat as `store` in the phone's settings view, writes through to the runtime", async () => {
    const { fixture, ctx, root, listener } = await boot();
    saveChat(fixture, "phone-chat", root, "hello alpha");
    const focus = phoneFocusCell(ctx);
    focus.switchTo("phone-chat");
    const view = phoneView(ctx, focus);
    expect(view.store).toBe(ctx.sessionHost.get("phone-chat")?.store);
    expect(view.store).not.toBe(ctx.store);
    view.settings = { ...ctx.settings, defaultModel: "picked-elsewhere" };
    expect(ctx.settings.defaultModel).toBe("picked-elsewhere");
    expect(listener.port).toBeGreaterThan(0);
  });

  it("falls back to the window's chat once the phone's chat is gone", async () => {
    const { fixture, ctx, root, call, state } = await boot();
    saveChat(fixture, "phone-chat", root, "hello alpha");
    await call("switchSession", { id: "phone-chat" });
    expect((await state()).sessionId).toBe("phone-chat");
    ctx.sessionHost.dispose("phone-chat", { save: false });
    expect((await state()).sessionId).toBe(ctx.sessionId);
  });

  it("serves the companion projection: no Mac path in the state or the list rows", async () => {
    const { fixture, ctx, root, call, state } = await boot();
    saveChat(fixture, "phone-chat", root, "hello alpha");
    await call("switchSession", { id: "phone-chat" });
    const snapshot = JSON.stringify(await state());
    expect(snapshot).not.toContain(root);
    const listed = await call("listSessions");
    const rows = (listed.result?.sessions ?? []) as Array<Record<string, unknown>>;
    const row = rows.find((candidate) => candidate.id === "phone-chat");
    expect(row).toMatchObject({ kind: "code", projectId: ctx.workspaceHash });
    expect(row).not.toHaveProperty("workspaceRoot");
    expect(row).not.toHaveProperty("worktreePath");
    expect(JSON.stringify(listed)).not.toContain(root);
  });

  it("answers the code method set: no agents or projects, the conversation and full-auto stay", async () => {
    const { call } = await boot();
    for (const method of [
      "listAgents",
      "wakeCodeProject",
      "deleteProject",
      "listProjects",
      "runAgent"
    ]) {
      expect((await call(method)).error?.message, method).toMatch(/not allowed for companion/);
    }
    expect((await call("setApprovalMode", { mode: "full-auto" })).error).toBeUndefined();
  });

  it("starts a new code chat for its own project, in the phone's view and never the window's", async () => {
    const { ctx, call, state } = await boot();
    const windowChat = ctx.sessionId;
    const activeBefore = ctx.settings.activeSessionId;
    const created = await call("createSession", { projectId: ctx.workspaceHash });
    expect(created.error).toBeUndefined();
    const sessionId = String(created.result?.sessionId);
    expect(sessionId).not.toBe(windowChat);
    expect((await state()).sessionId).toBe(sessionId);
    expect(ctx.sessionId).toBe(windowChat);
    expect(ctx.settings.activeSessionId).toBe(activeBefore);
    expect(ctx.sessionHost.get(sessionId)).toBeDefined();
    // The new chat belongs to this repo: the phone may keep using it.
    expect((await call("switchSession", { id: sessionId })).error).toBeUndefined();
  });

  it("refuses a new chat for another project, or with a path, worktree, branch or background", async () => {
    const { ctx, call } = await boot();
    const refused = [
      { projectId: "0000000000000000" },
      { projectId: ctx.workspaceHash, workspaceRoot: "/Users/ada/elsewhere" },
      { projectId: ctx.workspaceHash, useWorktree: true },
      { projectId: ctx.workspaceHash, branchName: "feature/x" },
      { projectId: ctx.workspaceHash, background: true },
      {}
    ];
    for (const params of refused) {
      expect((await call("createSession", params)).error, JSON.stringify(params)).toBeDefined();
    }
    expect(ctx.sessionHost.focused.sessionId).toBe(ctx.sessionId);
  });

  it("refuses a conversation of another repo and a chat", async () => {
    const { fixture, ctx, call } = await boot();
    const otherRepo = path.join(path.dirname(fixture.root), "other-repo");
    mkdirSync(otherRepo, { recursive: true });
    saveChat(fixture, "elsewhere", otherRepo, "hello beta");
    const chatRoot = path.join(ctx.configDir, "Chat Projects", "Projects", "notes");
    mkdirSync(chatRoot, { recursive: true });
    saveChat(fixture, "a-chat", chatRoot, "hello beta");
    for (const id of ["elsewhere", "a-chat"]) {
      for (const method of ["switchSession", "loadSession", "deleteSession"]) {
        expect((await call(method, { id })).error?.message, `${method} ${id}`).toMatch(
          /another runtime|not allowed/
        );
      }
    }
    expect(loadSession("elsewhere")).not.toBeNull();
    expect(loadSession("a-chat")).not.toBeNull();
  });

  it("refuses the window's token's absence and serves loopback only", async () => {
    const { listener } = await boot();
    const response = await fetch(`http://127.0.0.1:${listener.port}/api/state`);
    expect(response.status).toBe(401);
  });
});

describe("serving a phone", () => {
  it("is for every runtime but a test host", () => {
    expect(servesPhone()).toBe(true);
    vi.stubEnv("MOKUN_INERT", "1");
    expect(servesPhone()).toBe(false);
    vi.unstubAllEnvs();
  });

  it("sends the window's broadcasts to the listener too, and nothing else", () => {
    const calls: string[] = [];
    const server = (name: string) =>
      ({
        broadcastState: () => calls.push(`${name}:state`),
        broadcastSessionListUpdated: () => calls.push(`${name}:list`),
        refocusSession: () => calls.push(`${name}:refocus`)
      }) as never;
    const both = withPhoneListener(server("window"), server("phone"));
    both.broadcastState();
    both.broadcastSessionListUpdated();
    both.refocusSession();
    expect(calls).toEqual([
      "window:state",
      "phone:state",
      "window:list",
      "phone:list",
      "window:refocus"
    ]);
  });
});

describe("chat runtime phone listener", { timeout: 60_000 }, () => {
  /** A chat project's folder, as the Mac's chat runtime files its chats. */
  function chatProject(fixture: SessionHostFixture, name: string): string {
    const root = path.join(fixture.ctx.configDir, "Chat Projects", "Projects", name);
    mkdirSync(root, { recursive: true });
    return root;
  }

  it("lists every project's chats and the Mac's code chats, with no Mac path on a code row", async () => {
    const { fixture, root, call } = await boot("chat");
    saveChat(fixture, "notes-chat", chatProject(fixture, "notes"), "hello alpha");
    saveChat(fixture, "trip-chat", chatProject(fixture, "trip"), "hello beta");
    saveChat(fixture, "repo-chat", root, "hello alpha");
    const listed = await call("listSessions");
    const rows = (listed.result?.sessions ?? []) as Array<Record<string, unknown>>;
    const kinds = Object.fromEntries(rows.map((row) => [row.id, row.kind]));
    expect(kinds).toMatchObject({ "notes-chat": "chat", "trip-chat": "chat", "repo-chat": "code" });
    expect(rows.find((row) => row.id === "repo-chat")).not.toHaveProperty("workspaceRoot");
  });

  it("sends into the phone's chat while the window shows another, both live in one runtime", async () => {
    const { fixture, ctx, call, state } = await boot("chat");
    const windowChat = ctx.sessionId;
    saveChat(fixture, "phone-chat", chatProject(fixture, "notes"), "hello alpha");
    expect((await call("switchSession", { id: "phone-chat" })).error).toBeUndefined();
    expect((await call("sendMessage", { text: "alpha question" })).error).toBeUndefined();
    await vi.waitFor(
      () =>
        expect(
          ctx.sessionHost
            .get("phone-chat")
            ?.store.getState()
            .messages.map((m) => m.text)
        ).toContain("reply to alpha"),
      { timeout: 20_000 }
    );
    expect(ctx.sessionId).toBe(windowChat);
    expect((await state()).sessionId).toBe("phone-chat");
    // The Mac window opening the same chat finds the very scope the phone wrote into.
    ctx.doSwitchSession("phone-chat");
    expect(ctx.store).toBe(ctx.sessionHost.get("phone-chat")?.store);
  });

  it("refuses a code conversation: its code runtime is the one writer", async () => {
    const { fixture, root, call } = await boot("chat");
    saveChat(fixture, "repo-chat", root, "hello beta");
    for (const method of ["switchSession", "loadSession", "deleteSession"]) {
      expect((await call(method, { id: "repo-chat" })).error?.message, method).toMatch(
        /chat runtime/
      );
    }
    expect(loadSession("repo-chat")).not.toBeNull();
  });
});
