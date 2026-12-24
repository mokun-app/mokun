import { loadSession, withSessionThinkingState } from "@mokun/runtime";
import { describe, expect, it, vi } from "vitest";

import { sessionScopedIpcDeps } from "./ipc-session-deps.js";
import { createSessionHostFixture, GatedGateway } from "./test-support/session-host-fixture.js";

describe("saveSessionScope", () => {
  it("publishes the list change after a real save", () => {
    const { ctx } = createSessionHostFixture(new GatedGateway(() => ({ content: "ok" })));
    const { sessionId } = ctx.doCreateSession();
    const scope = ctx.sessionHost.get(sessionId);
    expect(scope).toBeDefined();
    if (!scope) return;
    scope.store.setState((prev) => ({
      ...prev,
      messages: [
        {
          id: "m1",
          role: "user",
          text: "hello there",
          createdAt: 1,
          order: 0,
          toolCalls: []
        } as never
      ]
    }));
    scope.dirty = true;
    const broadcast = vi.mocked(ctx.ipcServer.broadcastSessionListUpdated);
    broadcast.mockClear();

    ctx.saveCurrentSession();

    expect(broadcast).toHaveBeenCalledTimes(1);
    expect(loadSession(sessionId)?.messages).toHaveLength(1);
  });

  it("keeps a chat's own thinking level through save, dispose and reopen", () => {
    const { ctx } = createSessionHostFixture(new GatedGateway(() => ({ content: "ok" })));
    const { sessionId } = ctx.doCreateSession();
    const scope = ctx.sessionHost.get(sessionId)!;
    scope.store.setState((prev) => ({
      ...withSessionThinkingState(prev, "high"),
      messages: [
        { id: "m1", role: "user", text: "hello", createdAt: 1, order: 0, toolCalls: [] } as never
      ]
    }));
    scope.dirty = true;
    ctx.saveCurrentSession();
    expect(loadSession(sessionId)?.chatThinkingMode).toBe("high");

    ctx.sessionHost.dispose(sessionId, { save: false });
    const record = loadSession(sessionId);
    const reopened = ctx.sessionHost.open({
      sessionId,
      record,
      workspaceOverride: null,
      modelPick: { provider: "lmstudio", model: "qwen-test" },
      messages: [],
      todos: []
    });
    expect(reopened.store.getState().chatThinkingMode).toBe("high");
  });

  it("writes a chat without messages only when the user took them back", () => {
    const { ctx } = createSessionHostFixture(new GatedGateway(() => ({ content: "ok" })));
    const { sessionId } = ctx.doCreateSession();
    const scope = ctx.sessionHost.get(sessionId)!;
    const row = (role: string) => ({ id: role, role, text: role, createdAt: 1, order: 0 }) as never;
    const show = (role: string) =>
      scope.store.setState((prev) => ({ ...prev, messages: [row(role)] }));
    const stored = () => loadSession(sessionId)?.messages.map((message) => message.role);
    const { persistSession } = sessionScopedIpcDeps(ctx, scope);

    show("system");
    persistSession?.();
    expect(stored()).toBeUndefined();

    show("user");
    ctx.saveCurrentSession();
    show("system");
    ctx.saveCurrentSession();
    expect(stored()).toEqual(["user"]);

    persistSession?.();
    expect(stored()).toEqual(["system"]);
  });
});
