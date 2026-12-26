import { existsSync, mkdirSync, readdirSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getSessionsDir,
  listSessions,
  loadSession,
  type ChatCompletionRequest
} from "@mokun/runtime";

import { listFocusedProjectSessions } from "./session-search-wiring.js";
import {
  createSessionHostFixture,
  GatedGateway,
  type ScriptedReply,
  type SessionHostFixture,
  userText
} from "./test-support/session-host-fixture.js";

const fixtures: SessionHostFixture[] = [];
afterEach(() => {
  for (const fixture of fixtures.splice(0)) fixture.ctx.sessionHost.shutdown();
  vi.unstubAllEnvs();
});

/** Writes `<name>.txt` through a tool, then answers. */
const writer = (request: ChatCompletionRequest): ScriptedReply => {
  if (request.messages.some((m) => m.role === "tool")) return { content: "done" };
  const name = userText(request).match(/(alpha|beta)/)?.[1] ?? "x";
  return { toolCall: { name: "workspace_create", args: { path: `${name}.txt`, content: name } } };
};

async function until(condition: () => boolean): Promise<void> {
  for (let i = 0; i < 3_000 && !condition(); i++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  expect(condition()).toBe(true);
}

/** A chat-mode host with a managed Chat Workspace and an open incognito chat. */
function bootIncognito() {
  const fixture = createSessionHostFixture(new GatedGateway(writer));
  fixtures.push(fixture);
  const { ctx } = fixture;
  (ctx as { isChatMode: boolean }).isChatMode = true;
  const chatWorkspace = path.join(ctx.configDir, "Chat Workspace");
  mkdirSync(chatWorkspace, { recursive: true });
  const { sessionId } = ctx.doCreateSession(false, chatWorkspace, { incognito: true });
  return {
    ...fixture,
    sessionId,
    sessionRoot: path.join(chatWorkspace, "chats", sessionId),
    marker: path.join(ctx.configDir, "incognito", `${sessionId}.json`),
    traces: path.join(ctx.configDir, "traces", sessionId)
  };
}

describe("incognito chats", { timeout: 60_000 }, () => {
  it("work like any chat, are never saved, and leave nothing once the user moves on", async () => {
    const chat = bootIncognito();
    const { ctx } = chat;
    expect(ctx.sessionId).toBe(chat.sessionId);
    expect(ctx.store.getState().incognito).toBe(true);
    expect(existsSync(chat.marker)).toBe(true);

    await ctx.agentController.sendComposer("alpha task");
    expect(ctx.store.getState().messages.map((m) => m.text)).toContain("done");
    expect(readdirSync(chat.sessionRoot, { recursive: true })).toContainEqual(
      expect.stringMatching(/alpha\.txt$/)
    );
    ctx.saveCurrentSession();
    expect(loadSession(chat.sessionId)).toBeNull();

    ctx.doCreateSession();
    expect(ctx.sessionHost.get(chat.sessionId)).toBeUndefined();
    expect(existsSync(chat.sessionRoot)).toBe(false);
    expect(existsSync(chat.traces)).toBe(false);
    expect(existsSync(path.join(getSessionsDir(), `${chat.sessionId}.events.jsonl`))).toBe(false);
    expect(existsSync(chat.marker)).toBe(false);
    expect(ctx.unsavedSessions.peek(chat.sessionId)).toBeUndefined();
  });

  it("leaving a running incognito chat cancels it and purges once the run settled", async () => {
    const chat = bootIncognito();
    const { ctx, gateway } = chat;
    gateway.hold("alpha");
    const run = ctx.agentController.sendComposer("alpha task");
    await until(() => ctx.store.getState().generating);

    ctx.doCreateSession();
    // Focus is not a run — except for incognito: leaving ends it.
    expect(ctx.sessionHost.get(chat.sessionId)).toBeUndefined();
    gateway.release("alpha");
    await run;
    await until(() => !existsSync(chat.marker));
    expect(existsSync(chat.sessionRoot)).toBe(false);
    expect(existsSync(chat.traces)).toBe(false);
  });

  it("is not remembered as the chat to reopen and cannot be forked into a saved chat", async () => {
    const chat = bootIncognito();
    const { ctx } = chat;
    expect(ctx.settings.activeSessionId).not.toBe(chat.sessionId);
    await ctx.agentController.sendComposer("beta task");
    const userMessage = ctx.store.getState().messages.find((m) => m.role === "user");
    expect(() => ctx.doForkSession(userMessage!.id, chat.sessionId)).toThrow(/incognito/);
  });

  it("is not in the session list a phone reads, so the list needs no incognito field", async () => {
    const chat = bootIncognito();
    await chat.ctx.agentController.sendComposer("alpha task");
    chat.ctx.saveCurrentSession();
    for (const audience of ["phone", "host"] as const) {
      const ids = listFocusedProjectSessions(chat.ctx, audience).map((row) => row.id);
      expect(ids, audience).not.toContain(chat.sessionId);
    }
    expect(listSessions().map((row) => row.id)).not.toContain(chat.sessionId);
  });

  it("quitting purges it like leaving", async () => {
    const chat = bootIncognito();
    await chat.ctx.agentController.sendComposer("alpha task");
    chat.ctx.sessionHost.shutdown();
    expect(existsSync(chat.sessionRoot)).toBe(false);
    expect(existsSync(chat.marker)).toBe(false);
  });
});
