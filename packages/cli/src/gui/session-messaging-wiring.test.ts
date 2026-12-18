import { mkdirSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  loadSession,
  normalizeComposerQueueItem,
  type ChatCompletionRequest,
  type StoreMessage
} from "@mokun/runtime";

import {
  createSessionHostFixture,
  GatedGateway,
  type ScriptedReply,
  type SessionHostFixture
} from "./test-support/session-host-fixture.js";
import { sessionMessagingHost } from "./session-messaging-wiring.js";

const fixtures: SessionHostFixture[] = [];
afterEach(() => {
  for (const fixture of fixtures.splice(0)) fixture.ctx.sessionHost.shutdown();
  vi.unstubAllEnvs();
});

function boot(reply: (request: ChatCompletionRequest) => ScriptedReply): SessionHostFixture {
  const fixture = createSessionHostFixture(new GatedGateway(reply));
  fixtures.push(fixture);
  return fixture;
}

async function until(condition: () => boolean, describe?: () => unknown): Promise<void> {
  for (let i = 0; i < 3_000 && !condition(); i++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  expect(condition(), describe ? JSON.stringify(describe(), null, 1) : undefined).toBe(true);
}

function contentOf(message: ChatCompletionRequest["messages"][number] | undefined): string {
  if (!message) return "";
  return typeof message.content === "string" ? message.content : JSON.stringify(message.content);
}

/** The request's last real user message (harness reminders skipped), or "" once a tool answered it. */
function pendingUserText(request: ChatCompletionRequest): string {
  for (let i = request.messages.length - 1; i >= 0; i--) {
    const message = request.messages[i]!;
    // Run controls ride as system notes behind the message they describe.
    if (message.role === "system") continue;
    if (message.role !== "user") return "";
    const text = contentOf(message);
    if (!text.startsWith("<system-reminder>")) return text;
  }
  return "";
}

function messagesOf(fixture: SessionHostFixture, sessionId: string): StoreMessage[] {
  const scope = fixture.ctx.sessionHost.get(sessionId);
  if (scope) return scope.store.getState().messages;
  return (loadSession(sessionId)?.messages ?? []) as unknown as StoreMessage[];
}

function transcript(fixture: SessionHostFixture, sessionId: string): string[] {
  return messagesOf(fixture, sessionId).map((m) => `${m.role}:${m.text.slice(0, 160)}`);
}

describe("session messaging over the SessionHost", { timeout: 60_000 }, () => {
  it("a chat hands a saved chat work in the background and gets its answer back", async () => {
    let chatA = "";
    let chatB = "";
    const fixture = boot((request) => {
      const pending = pendingUserText(request);
      if (pending.includes("delegate gamma")) {
        return {
          toolCall: {
            name: "session",
            args: { action: "send", to: chatB, message: "please run gamma", intent: "request" }
          }
        };
      }
      if (pending.includes("please run gamma")) {
        return {
          toolCall: {
            name: "session",
            args: { action: "send", to: chatA, message: "gamma done", intent: "reply" }
          }
        };
      }
      if (pending.includes("gamma done")) return { content: "thanks noted" };
      return { content: "ok" };
    });
    const { ctx } = fixture;
    chatA = ctx.sessionId;
    await ctx.agentController.sendComposer("alpha task");
    chatB = ctx.doCreateSession().sessionId;
    await ctx.agentController.sendComposer("beta task");
    ctx.doSwitchSession(chatA);
    // B is idle and unfocused: saved and released, reachable only from disk.
    await until(() => ctx.sessionHost.get(chatB) === undefined);

    await ctx.agentController.sendComposer("delegate gamma to the other chat");

    await until(
      () =>
        messagesOf(fixture, chatA).some((m) => m.role === "assistant" && m.text === "thanks noted"),
      () => ({ a: transcript(fixture, chatA), b: transcript(fixture, chatB) })
    );
    expect(ctx.sessionId).toBe(chatA);
    const atB = messagesOf(fixture, chatB).find((m) => m.fromSession);
    expect(atB?.fromSession).toMatchObject({ sessionId: chatA, hop: 1 });
    expect(atB?.text).toContain("[Message from another Mokun session:");
    expect(atB?.text).toContain("please run gamma");
    const atA = messagesOf(fixture, chatA).find((m) => m.fromSession);
    expect(atA?.fromSession).toMatchObject({ sessionId: chatB, hop: 2 });
    expect(atA?.text).toContain("gamma done");
  });

  it("a running chat reads a message at its next step instead of being restarted", async () => {
    const fixture = boot((request) => {
      if (pendingUserText(request).includes("note from b")) return { content: "ack note" };
      return { content: "alpha answer" };
    });
    const { ctx, gateway } = fixture;
    const chatA = ctx.sessionId;
    gateway.hold("alpha");
    const runA = ctx.agentController.sendComposer("alpha question");
    await until(() => ctx.store.getState().generating);
    ctx.doCreateSession();
    const scopeB = ctx.sessionHost.focused;

    const listed = JSON.parse(
      await scopeB.executeBuiltinTool({
        id: "call-list",
        type: "function",
        function: { name: "list_sessions", arguments: "{}" }
      })
    ) as { sessions: Array<{ sessionId: string; status: string }> };
    expect(listed.sessions[0]).toMatchObject({ sessionId: chatA, status: "running" });

    const sent = JSON.parse(
      await scopeB.executeBuiltinTool({
        id: "call-send",
        type: "function",
        function: {
          name: "send_session_message",
          arguments: JSON.stringify({ to: chatA, message: "note from b", intent: "inform" })
        }
      })
    ) as { success: boolean; delivery: string };
    expect(sent).toMatchObject({ success: true, delivery: "steered" });
    expect(ctx.sessionHost.get(chatA)?.store.getState().composerQueue?.[0]?.steer).toBe(true);

    gateway.release("alpha");
    await runA;
    await until(
      () => messagesOf(fixture, chatA).some((m) => m.role === "assistant" && m.text === "ack note"),
      () => ({
        a: transcript(fixture, chatA),
        queue: ctx.sessionHost.get(chatA)?.store.getState().composerQueue
      })
    );
    expect(messagesOf(fixture, chatA).filter((m) => m.fromSession)).toHaveLength(1);
    // The model is told a session sent it — never that the user did.
    const seen = fixture.gateway.requests.find((r) =>
      r.messages.some((m) => contentOf(m).includes("note from b"))
    );
    const notes = seen?.messages.map(contentOf).join("\n") ?? "";
    expect(notes).toContain("another Mokun session sent 1 message");
    expect(notes).not.toContain("The user added the latest");
  });

  it("an FYI starts no run: a saved chat keeps it on disk and an idle live chat reads it with its next run", async () => {
    const fixture = boot(() => ({ content: "ok" }));
    const { ctx, gateway } = fixture;
    const chatA = ctx.sessionId;
    await ctx.agentController.sendComposer("alpha task");
    const chatB = ctx.doCreateSession().sessionId;
    await ctx.agentController.sendComposer("beta task");
    ctx.doSwitchSession(chatA);
    await until(() => ctx.sessionHost.get(chatB) === undefined);

    const sendFyi = async (to: string, message: string): Promise<Record<string, unknown>> =>
      JSON.parse(
        await ctx.sessionHost.focused.executeBuiltinTool({
          id: `call-fyi-${to}`,
          type: "function",
          function: {
            name: "send_session_message",
            arguments: JSON.stringify({ to, message, intent: "inform" })
          }
        })
      ) as Record<string, unknown>;

    // Saved, released chat: noted on disk, no model request made for it.
    const requestsBefore = gateway.requests.length;
    expect(await sendFyi(chatB, "Do not overwrite src/scene.js")).toMatchObject({
      success: true,
      delivery: "noted"
    });
    await until(() => ctx.sessionHost.get(chatB) === undefined);
    expect(gateway.requests.length).toBe(requestsBefore);
    const stored = messagesOf(fixture, chatB).filter((m) => m.fromSession);
    expect(stored).toHaveLength(1);
    expect(stored[0]?.fromSession).toMatchObject({ sessionId: chatA, intent: "inform" });
    expect(stored[0]?.text).toContain("Do not overwrite src/scene.js");

    // The chat's next run starts cold from the store and reads it.
    ctx.doSwitchSession(chatB);
    await ctx.agentController.sendComposer("what changed?");
    const coldSeen = gateway.requests.at(-1)?.messages.map(contentOf).join("\n") ?? "";
    expect(coldSeen).toContain("Do not overwrite src/scene.js");

    // A warm idle chat (live history already built) gets the note appended to it.
    ctx.doSwitchSession(chatA);
    ctx.doCreateSession();
    const scopeC = ctx.sessionHost.focused;
    const chatC = scopeC.sessionId;
    await ctx.agentController.sendComposer("gamma task");
    ctx.doSwitchSession(chatA);
    const sendFromA = await ctx.sessionHost.focused.executeBuiltinTool({
      id: "call-fyi-c",
      type: "function",
      function: {
        name: "send_session_message",
        arguments: JSON.stringify({
          to: chatC,
          message: "I own src/tracker.js now",
          intent: "inform"
        })
      }
    });
    expect(JSON.parse(sendFromA)).toMatchObject({ success: true, delivery: "noted" });
    ctx.doSwitchSession(chatC);
    await ctx.agentController.sendComposer("continue");
    const warmSeen = gateway.requests.at(-1)?.messages.map(contentOf).join("\n") ?? "";
    expect(warmSeen).toContain("I own src/tracker.js now");
    expect(warmSeen).toContain("gamma task");
  });

  it("an FYI still waiting in a chat's queue is kept when the chat is released", async () => {
    const fixture = boot(() => ({ content: "ok" }));
    const { ctx } = fixture;
    await ctx.agentController.sendComposer("alpha task");
    const chatA = ctx.sessionId;
    ctx.sessionHost.focused.controller.enqueueComposerFollowUp(
      normalizeComposerQueueItem({
        text: "[Message from another Mokun session: session sess-x]\n\nI own src/tracker.js",
        steer: true,
        fromSession: { sessionId: "sess-x", intent: "inform", hop: 1 }
      })!
    );
    expect(ctx.sessionHost.get(chatA)?.store.getState().composerQueue).toHaveLength(1);

    ctx.sessionHost.dispose(chatA, { save: true });

    const stored = messagesOf(fixture, chatA).filter((m) => m.fromSession);
    expect(stored).toHaveLength(1);
    expect(stored[0]?.text).toContain("I own src/tracker.js");
  });

  it("read_session shows a running peer, a saved peer and nothing an incognito chat said", async () => {
    const fixture = boot((request) => {
      const pending = pendingUserText(request);
      if (pending.includes("beta")) return { content: "beta answer" };
      if (pending.includes("secret")) return { content: "secret answer" };
      return { content: "alpha answer" };
    });
    const { ctx, gateway } = fixture;
    const chatA = ctx.sessionId;
    gateway.hold("alpha");
    const runA = ctx.agentController.sendComposer("alpha question");
    await until(() => ctx.store.getState().generating);

    ctx.doCreateSession();
    const scopeB = ctx.sessionHost.focused;
    const read = async (to: string): Promise<Record<string, unknown>> =>
      JSON.parse(
        await scopeB.executeBuiltinTool({
          id: `call-read-${to}`,
          type: "function",
          function: { name: "read_session", arguments: JSON.stringify({ sessionId: to }) }
        })
      ) as Record<string, unknown>;

    // A running peer: its rows as they are now.
    const running = await read(chatA);
    expect(running).toMatchObject({ success: true, status: "running", live: true });
    expect(String(running.transcript)).toContain("alpha question");
    gateway.release("alpha");
    await runA;

    // A saved peer: read from the store, no chat opened for it.
    await until(() => ctx.sessionHost.get(chatA) === undefined);
    const saved = await read(chatA);
    expect(saved).toMatchObject({ success: true, live: false, status: "idle" });
    expect(String(saved.transcript)).toContain("alpha answer");
    expect(ctx.sessionHost.get(chatA)).toBeUndefined();

    expect(await read(scopeB.sessionId)).toMatchObject({ success: false, code: "self" });
    expect(await read("no-such-chat")).toMatchObject({ success: false, code: "not_found" });
  });

  it("a chat cannot peek at an incognito peer", async () => {
    const fixture = boot(() => ({ content: "secret answer" }));
    const { ctx, gateway } = fixture;
    (ctx as { isChatMode: boolean }).isChatMode = true;
    const chatWorkspace = path.join(ctx.configDir, "Chat Workspace");
    mkdirSync(chatWorkspace, { recursive: true });
    const reader = ctx.sessionHost.focused;
    const release = ctx.sessionHost.hold(reader.sessionId);
    gateway.hold("secret");
    const incognito = ctx.doCreateSession(false, chatWorkspace, { incognito: true });
    const run = ctx.agentController.sendComposer("secret question");
    await until(() => ctx.store.getState().generating);

    const host = sessionMessagingHost(ctx, reader);
    expect(ctx.sessionHost.get(incognito.sessionId)?.incognito).toBe(true);
    expect(host.peek(incognito.sessionId)).toBeNull();
    expect(host.open(incognito.sessionId)).toBeNull();
    expect(host.liveSessions().map((live) => live.state.sessionId)).not.toContain(
      incognito.sessionId
    );
    gateway.release("secret");
    await run;
    release();
  });
});
