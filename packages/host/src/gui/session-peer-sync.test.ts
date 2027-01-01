import { rmSync, writeFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import {
  loadSession,
  parseApprovalMode,
  saveSession,
  TurnFidelityPlane,
  type ApprovalMode,
  type StoreMessage
} from "@mokun/runtime";

import { runExecPrompt } from "../headless-exec.js";
import { sessionIpcDeps } from "./ipc-deps-session.js";
import { sessionScopedIpcDeps } from "./ipc-session-deps.js";
import { openSessionScope } from "./session-focus.js";
import { syncScopeFromDisk } from "./session-peer-sync.js";
import type { SessionScope } from "./session-scope.js";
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
  return fixture.ctx;
}

const row = (id: string, role: string, text: string, order: number) =>
  ({ id, role, text, createdAt: order, order }) as StoreMessage;

const shown = (scope: SessionScope) => scope.store.getState().messages.map((m) => m.text);
const stored = (id: string) => loadSession(id)?.messages.map((m) => m.text);

/** A live, saved chat with one exchange. */
function savedChat() {
  const ctx = boot();
  const scope = ctx.sessionHost.focused;
  scope.store.setState((prev) => ({
    ...prev,
    messages: [row("u1", "user", "one", 1), row("a1", "assistant", "answer one", 2)]
  }));
  ctx.saveCurrentSession();
  return { ctx, scope };
}

/** What another process stores: its messages behind the ones already saved. */
function peerWrites(ctx: ReturnType<typeof boot>, id: string, ...added: StoreMessage[]): void {
  const record = loadSession(id)!;
  saveSession(id, { messages: [...record.messages, ...added] }, ctx.settings, record.workspaceRoot);
}

describe("a chat another process writes while it is live here", { timeout: 60_000 }, () => {
  it("takes over the peer's question and the answer that lands after it", () => {
    const { ctx, scope } = savedChat();
    expect(ctx.isChatMode).toBe(false);
    peerWrites(ctx, scope.sessionId, row("u2", "user", "two", 3));
    syncScopeFromDisk(ctx, scope);
    expect(shown(scope)).toEqual(["one", "answer one", "two"]);

    // An answer does not move `updatedAt`.
    const before = loadSession(scope.sessionId)?.updatedAt;
    peerWrites(ctx, scope.sessionId, row("a2", "assistant", "answer two", 4));
    expect(loadSession(scope.sessionId)?.updatedAt).toBe(before);
    syncScopeFromDisk(ctx, scope);
    expect(shown(scope)).toEqual(["one", "answer one", "two", "answer two"]);
  });

  it("never saves its older transcript over the peer's turns", () => {
    const { ctx, scope } = savedChat();
    peerWrites(ctx, scope.sessionId, row("u2", "user", "two", 3));
    scope.dirty = true;
    ctx.saveCurrentSession();
    expect(stored(scope.sessionId)).toEqual(["one", "answer one", "two"]);
  });

  it("starts a turn from the stored state, and not while the peer runs one", () => {
    const { ctx, scope } = savedChat();
    const { claimForRun } = sessionScopedIpcDeps(ctx, scope);
    peerWrites(ctx, scope.sessionId, row("u2", "user", "two", 3));
    writeFileSync(scope.crashMarkerPath, JSON.stringify({ startedAt: 1, pid: process.ppid }));
    expect(claimForRun()).toBe(false);
    expect(shown(scope)).toEqual(["one", "answer one"]);

    rmSync(scope.crashMarkerPath);
    expect(claimForRun()).toBe(true);
    expect(shown(scope)).toEqual(["one", "answer one", "two"]);
  });

  it("refuses a headless turn while the peer runs one, and says so", async () => {
    const { ctx, scope } = savedChat();
    ctx.ensureWorkspaceBoundaryReady = () => Promise.resolve();
    ctx.mcpStacks.ensure = (() => Promise.resolve()) as unknown as typeof ctx.mcpStacks.ensure;
    writeFileSync(scope.crashMarkerPath, JSON.stringify({ startedAt: 1, pid: process.ppid }));
    const said: string[] = [];
    const run = await runExecPrompt(ctx, scope, "three", (line) => said.push(line));
    expect(run).toEqual({ exitCode: 2, outcome: "failed" });
    expect(said.join()).toContain("running in another Mokun");
    expect(shown(scope)).toEqual(["one", "answer one"]);
  });

  it("keeps an answer it has not saved yet when a peer only rewrote the record", () => {
    const { ctx, scope } = savedChat();
    const answer = row("a2", "assistant", "the last answer", 4);
    scope.store.setState((prev) => ({
      ...prev,
      messages: [...prev.messages, row("u2", "user", "two", 3), answer]
    }));
    scope.dirty = true;
    const record = loadSession(scope.sessionId)!;
    saveSession(
      scope.sessionId,
      { messages: record.messages, chatMcpServers: ["notes"] },
      ctx.settings,
      record.workspaceRoot
    );
    syncScopeFromDisk(ctx, scope);
    const all = ["one", "answer one", "two", "the last answer"];
    expect(shown(scope)).toEqual(all);
    expect(scope.dirty).toBe(true);
    ctx.saveCurrentSession();
    expect(stored(scope.sessionId)).toEqual(all);
  });

  it("keeps rewound rows away when a peer only rewrote the record", () => {
    const { ctx, scope } = savedChat();
    scope.store.setState((prev) => ({ ...prev, messages: prev.messages.slice(0, 1) }));
    scope.dirty = true;
    const record = loadSession(scope.sessionId)!;
    saveSession(
      scope.sessionId,
      { messages: record.messages, chatMcpServers: ["notes"] },
      ctx.settings,
      record.workspaceRoot
    );
    syncScopeFromDisk(ctx, scope);
    expect(shown(scope)).toEqual(["one"]);
  });

  it("keeps its rows when only the record around the transcript changed", () => {
    const { ctx, scope } = savedChat();
    const { messages } = scope.store.getState();
    const record = loadSession(scope.sessionId)!;
    saveSession(
      scope.sessionId,
      { messages: record.messages, chatMcpServers: ["notes"] },
      ctx.settings,
      record.workspaceRoot
    );
    syncScopeFromDisk(ctx, scope);
    expect(scope.store.getState().messages).toBe(messages);
    expect(scope.pins.chatMcpServers).toEqual(["notes"]);
  });
});

describe("the approval mode belongs to the chat", { timeout: 60_000 }, () => {
  const pick = (scope: SessionScope, approvalMode: ApprovalMode) =>
    scope.store.setState((prev) => ({ ...prev, approvalMode }));
  const modeOf = (scope: SessionScope) => scope.store.getState().approvalMode;

  it("survives leaving and reopening the chat", () => {
    const { ctx, scope } = savedChat();
    pick(scope, "ask");
    ctx.doCreateSession();
    ctx.sessionHost.dispose(scope.sessionId, { save: true });
    expect(modeOf(openSessionScope(ctx, scope.sessionId))).toBe("ask");
  });

  it("survives for a chat nothing was sent in", () => {
    const ctx = boot();
    const { sessionId } = ctx.doCreateSession();
    pick(ctx.sessionHost.focused, "plan");
    ctx.sessionHost.dispose(sessionId, { save: true });
    expect(modeOf(openSessionScope(ctx, sessionId))).toBe("plan");
  });

  it("is not changed by the mode of a headless run", () => {
    const { ctx, scope } = savedChat();
    pick(scope, "ask");
    ctx.saveCurrentSession();
    ctx.headlessRun = { dangerouslySkipSandbox: false };
    pick(scope, "full-auto");
    ctx.saveCurrentSession();
    expect(parseApprovalMode(loadSession(scope.sessionId)?.approvalMode)).toBe("ask");
  });

  it("goes along into a fork", () => {
    const { ctx, scope } = savedChat();
    pick(scope, "plan");
    const { sessionId } = ctx.doForkSession("a1", scope.sessionId);
    expect(modeOf(ctx.sessionHost.get(sessionId)!)).toBe("plan");
  });

  it("leaves the source chat's checkpoints out of a fork", () => {
    const { ctx, scope } = savedChat();
    scope.store.setState((prev) => ({
      ...prev,
      messages: prev.messages.map((m) => (m.id === "u1" ? { ...m, checkpointRunId: "run-1" } : m))
    }));
    const { sessionId } = ctx.doForkSession("a1", scope.sessionId);
    expect(loadSession(sessionId)?.messages[0]?.checkpointRunId).toBeUndefined();
    expect(scope.store.getState().messages[0]?.checkpointRunId).toBe("run-1");
  });

  it("tells a fork that both chats work on the same files, and stores it", () => {
    const { ctx, scope } = savedChat();
    const { sessionId } = ctx.doForkSession("a1", scope.sessionId);
    const last = loadSession(sessionId)?.messages.at(-1);
    expect(last).toMatchObject({ noticeKind: "chat_forked", noticeArgs: { fromWorktree: false } });
    expect(shown(scope)).toEqual(["one", "answer one"]);
    // The copy ends where the work ends: there is nothing to warn the model about.
    expect(last?.modelText).toBeUndefined();
  });

  it("tells the model of a fork that the files hold work it does not know", () => {
    const { ctx, scope } = savedChat();
    scope.store.applyUserMessage("two");
    scope.store.applyAssistantMessage("answer two");
    const { sessionId } = ctx.doForkSession("a1", scope.sessionId);
    const messages = loadSession(sessionId)?.messages ?? [];
    expect(messages.map((message) => message.text)).not.toContain("answer two");
    expect(messages.at(-1)?.modelText).toContain("later work that is not in this conversation");
  });

  it("leaves the screen when it is archived, and no other chat does", () => {
    const { ctx, scope } = savedChat();
    const { sessionId: copy } = ctx.doForkSession("a1", scope.sessionId);
    const { fileSession } = sessionIpcDeps(ctx, new TurnFidelityPlane());
    fileSession(scope.sessionId, { archived: true });
    expect(ctx.sessionHost.focused.sessionId).toBe(copy);
    fileSession(copy, { archived: true });
    expect(ctx.sessionHost.focused.sessionId).not.toBe(copy);
    expect(shown(ctx.sessionHost.focused)).toEqual([]);
  });

  it("forks a first message into a new chat with its text to change", () => {
    const { ctx, scope } = savedChat();
    const { sessionId, draft } = ctx.doForkSession("u1", scope.sessionId);
    expect(draft).toBe("one");
    expect(ctx.sessionHost.get(sessionId)?.store.getState().messages).toEqual([]);
    expect(loadSession(sessionId)).toBeNull();
  });
});
