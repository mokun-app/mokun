// Two local clients of one runtime, each with a view of its own (`x-mokun-view`), over a
// real server and real sockets.
import { existsSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import {
  getSessionsDir,
  IpcServer,
  listSessions,
  parkUserInputAsk,
  saveSession,
  type IpcServerDeps
} from "@mokun/runtime";

import { buildIpcServerDeps } from "./build-ipc-server-deps.js";
import { localViews } from "./client-views.js";
import { localViewFocusCell, phoneFocusCell } from "./focus-cell.js";
import { createSettingsUpdater } from "./settings-apply.js";
import {
  createSessionHostFixture,
  GatedGateway,
  type SessionHostFixture
} from "./test-support/session-host-fixture.js";

const fixtures: SessionHostFixture[] = [];
const servers: IpcServer[] = [];
const sockets: WebSocket[] = [];
afterEach(() => {
  vi.useRealTimers();
  for (const socket of sockets.splice(0)) socket.close();
  for (const server of servers.splice(0)) server.stop();
  for (const fixture of fixtures.splice(0)) fixture.ctx.sessionHost.shutdown();
  vi.unstubAllEnvs();
});

interface Frame {
  type: string;
  sessionId?: string;
  data?: Record<string, unknown>;
}

interface Client {
  frames: Frame[];
  socket: WebSocket;
  /** The chat the last frames named. */
  shown(): string;
  /** Frames since `mark` that change what the client looks at. */
  viewChangesSince(mark: number): Frame[];
}

/** Everything a patch may carry about chats a client is not looking at. */
const ABOUT_OTHER_CHATS = new Set(["sessionActivity", "unseenCompletions"]);

async function until(done: () => boolean): Promise<void> {
  for (let i = 0; i < 1_000 && !done(); i++) await new Promise((r) => setTimeout(r, 5));
  expect(done()).toBe(true);
}

/** Lets the coalesced broadcasts (and anything they would wrongly send) arrive. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 200));

function boot(mode: "chat" | "code" = "code") {
  const fixture = createSessionHostFixture(new GatedGateway(() => ({ content: "done" })));
  fixtures.push(fixture);
  const { ctx, root } = fixture;
  if (mode === "chat") Object.assign(ctx, { isChatMode: true, guiMode: "chat" });
  return { fixture, ctx, root };
}

async function serve(booted = boot(), tier: "local" | "companion" = "local") {
  const { ctx } = booted;
  const probes = { startProviderProbes: () => {} };
  const openView = vi.fn(localViews(ctx, probes));
  const settingsUpdater = createSettingsUpdater(ctx);
  const deps: IpcServerDeps = buildIpcServerDeps(ctx, { ...probes, settingsUpdater });
  const server = new IpcServer(deps, 0, { openView, clientAuthTier: tier });
  servers.push(server);
  ctx.ipcServer = server;
  ctx.sessionHost.onFocusChange(() => server.refocusSession());
  const port = await server.start();
  const headers = (view?: string): Record<string, string> => ({
    "x-mokun-token": server.getAuthToken(),
    ...(view !== undefined ? { "x-mokun-view": view } : {})
  });
  const url = (route: string) => `http://127.0.0.1:${port}${route}`;

  const connect = async (view?: string): Promise<Client> => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/`, { headers: headers(view) });
    sockets.push(socket);
    const frames: Frame[] = [];
    socket.on("message", (data) => frames.push(JSON.parse(String(data)) as Frame));
    await until(() => frames.some((frame) => frame.type === "state"));
    const sessionIdOf = (frame: Frame) =>
      frame.type === "state" ? (frame.data?.sessionId as string) : frame.sessionId;
    return {
      frames,
      socket,
      shown: () => frames.map(sessionIdOf).filter(Boolean).at(-1)!,
      viewChangesSince: (mark) => {
        const before = frames.slice(0, mark).map(sessionIdOf).filter(Boolean).at(-1);
        return frames.slice(mark).filter((frame) => {
          if (frame.type === "state") return true;
          if (frame.type !== "statePatch") return false;
          if (frame.sessionId !== before) return true;
          return Object.keys(frame.data ?? {}).some((key) => !ABOUT_OTHER_CHATS.has(key));
        });
      }
    };
  };

  const call = async (method: string, params: unknown = {}, view?: string, sessionId?: string) => {
    const response = await fetch(url("/api/action"), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers(view) },
      body: JSON.stringify({ id: "r", method, params, ...(sessionId ? { sessionId } : {}) })
    });
    return (await response.json()) as {
      result?: Record<string, unknown>;
      error?: unknown;
    };
  };
  const state = async (view?: string) =>
    (await (await fetch(url("/api/state"), { headers: headers(view) })).json()) as Record<
      string,
      unknown
    >;
  return { ...booted, server, openView, connect, call, state, headers, url };
}

function saveChat(fixture: SessionHostFixture, id: string, root: string, text: string): void {
  saveSession(id, { messages: [{ role: "user", text, createdAt: 1 }] }, fixture.ctx.settings, root);
}

/** The host's listener counts: what a view adds there it has to take away again. */
function subscriptions(host: object) {
  const inner = host as unknown as Record<string, { size: number }>;
  return {
    activity: inner.activityListeners!.size,
    focus: inner.focusListeners!.size,
    folders: inner.folderListeners!.size,
    holds: inner.holds!.size,
    shown: inner.shown!.size,
    read: inner.read!.size
  };
}

describe("two local views of one runtime", { timeout: 60_000 }, () => {
  it("creating and switching in one view changes nothing another one looks at", async () => {
    const { fixture, ctx, root, connect, call, state } = await serve();
    saveChat(fixture, "orchard-chat", root, "prune the apple trees");
    const windowChat = ctx.sessionId;
    const app = await connect();
    const terminal = await connect("terminal-view");
    expect(app.shown()).toBe(windowChat);
    // A view never starts on the window's chat.
    expect(terminal.shown()).not.toBe(windowChat);

    let mark = app.frames.length;
    const created = (await call("createSession", {}, "terminal-view")).result!.sessionId;
    await call("switchSession", { id: "orchard-chat" }, "terminal-view");
    await settle();
    expect(created).not.toBe(windowChat);
    expect(terminal.shown()).toBe("orchard-chat");
    expect(app.viewChangesSince(mark)).toEqual([]);
    expect(ctx.sessionId).toBe(windowChat);
    expect(ctx.settings.activeSessionId).toBe(windowChat);
    expect((await state()).sessionId).toBe(windowChat);
    expect((await state("terminal-view")).sessionId).toBe("orchard-chat");

    mark = terminal.frames.length;
    const next = (await call("createSession", {})).result!.sessionId;
    await settle();
    expect(app.shown()).toBe(next);
    expect(terminal.viewChangesSince(mark)).toEqual([]);
    // Chats opened and left without a message leave no file and no row.
    expect(listSessions().map((row) => row.id)).toEqual(["orchard-chat"]);
    expect(existsSync(path.join(getSessionsDir(), `${String(created)}.json`))).toBe(false);
  });

  it("shows an ask where its chat is, takes one answer and tells the other it is stale", async () => {
    const { fixture, ctx, root, connect, call, state } = await serve();
    saveChat(fixture, "orchard-chat", root, "prune the apple trees");
    const app = await connect();
    const terminal = await connect("terminal-view");
    await call("switchSession", { id: "orchard-chat" }, "terminal-view");
    const step = (id: string, question: string) => ({
      id,
      question,
      options: [{ id: "a", label: "Apple" }],
      allowFreeform: false
    });
    const answered = parkUserInputAsk(ctx.sessionHost.get("orchard-chat")!.store, {
      id: "q-orchard",
      steps: [step("tree", "Which tree?"), step("month", "Which month?")]
    });
    await settle();
    expect((await state("terminal-view")).pendingUserInput).toMatchObject({ id: "q-orchard" });
    const seenByApp = await state();
    expect(seenByApp.pendingUserInput).toBeUndefined();
    expect(seenByApp.sessionActivity).toMatchObject({
      "orchard-chat": { status: "waiting_input" }
    });
    expect(app.viewChangesSince(1)).toEqual([]);

    const answer = { id: "q-orchard", optionId: "a", answer: "Apple", stepIndex: 0, then: "next" };
    const both = await Promise.all([
      call("resolveUserInput", answer, "terminal-view"),
      call("resolveUserInput", answer)
    ]);
    expect(both.map((reply) => reply.result)).toEqual(
      expect.arrayContaining([
        { success: true },
        { success: false, reason: "stale user input", error: "stale_ask" }
      ])
    );
    await settle();
    expect((await state("terminal-view")).pendingUserInput).toMatchObject({ stepIndex: 1 });
    expect(terminal.shown()).toBe("orchard-chat");
    await call("resolveUserInput", { id: "q-orchard", cancelled: true }, "terminal-view");
    await expect(answered).resolves.toBeNull();
  });

  it("tells every view when the list changes", async () => {
    const { fixture, root, connect, call } = await serve();
    saveChat(fixture, "orchard-chat", root, "prune the apple trees");
    const app = await connect();
    const terminal = await connect("terminal-view");
    await call("renameSession", { id: "orchard-chat", title: "Orchard" }, "terminal-view");
    await until(() =>
      [app, terminal].every((c) => c.frames.some((f) => f.type === "sessionListUpdated"))
    );
  });

  it("reads a chat in a view as the window does, and marks no run unseen under its eyes", async () => {
    const { fixture, ctx, root, connect, call } = await serve();
    saveChat(fixture, "orchard-chat", root, "prune the apple trees");
    const finish = async (chat: string) => {
      const { store } = ctx.sessionHost.get(chat)!;
      store.setState((prev) => ({ ...prev, generating: true, lastRunOutcome: undefined }));
      store.setState((prev) => ({ ...prev, generating: false, lastRunOutcome: "completed" }));
    };
    const letGo = ctx.sessionHost.hold("orchard-chat");
    await call("switchSession", { id: "orchard-chat" }, "terminal-view");
    // No socket yet: nobody is looking.
    await finish("orchard-chat");
    expect(ctx.sessionHost.unseenCompletions()).toEqual(["orchard-chat"]);
    await connect("terminal-view");
    expect(ctx.sessionHost.unseenCompletions()).toEqual([]);
    await finish("orchard-chat");
    expect(ctx.sessionHost.unseenCompletions()).toEqual([]);
    letGo();
  });

  it("lets go of its chat and every subscription once the grace period after its last socket ends", async () => {
    const { fixture, ctx, root, connect, call } = await serve();
    saveChat(fixture, "orchard-chat", root, "prune the apple trees");
    await connect();
    const before = subscriptions(ctx.sessionHost);
    const terminal = await connect("terminal-view");
    await call("switchSession", { id: "orchard-chat" }, "terminal-view");
    await settle();
    expect(subscriptions(ctx.sessionHost)).not.toEqual(before);
    expect(ctx.sessionHost.get("orchard-chat")).toBeDefined();

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const closed = new Promise((resolve) => terminal.socket.once("close", resolve));
    terminal.socket.close();
    await closed;
    for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
    // Within the grace period the view keeps its chat.
    expect(ctx.sessionHost.get("orchard-chat")).toBeDefined();
    await vi.advanceTimersByTimeAsync(60_000);
    vi.useRealTimers();
    await until(() => ctx.sessionHost.get("orchard-chat") === undefined);
    expect(subscriptions(ctx.sessionHost)).toEqual(before);
  });

  it("never lets a call of an unknown view act on the window's chat", async () => {
    const { ctx, call, state } = await serve();
    const windowChat = ctx.sessionId;
    expect((await call("sendMessage", { text: "hello" }, "one-shot")).error).toBeUndefined();
    await settle();
    expect(ctx.sessionHost.get(windowChat)!.store.getState().messages).toEqual([]);
    expect((await state("one-shot")).sessionId).not.toBe(windowChat);
  });

  it("says it has views, and refuses a view name that is no id", async () => {
    const { call, headers, url, openView } = await serve();
    const health = await (await fetch(url("/health"), { headers: headers() })).json();
    expect(health).toMatchObject({ features: ["views"] });
    const refused = await fetch(url("/api/state"), { headers: headers("not an id") });
    expect(refused.status).toBe(400);
    expect((await call("listSessions", {}, "x".repeat(65))).error).toBeDefined();
    expect(openView).not.toHaveBeenCalled();
  });

  it("ignores the header on the companion tier", async () => {
    const { ctx, headers, url, openView, state } = await serve(boot(), "companion");
    expect((await state("terminal-view")).sessionId).toBe(ctx.sessionId);
    const health = await (await fetch(url("/health"), { headers: headers() })).json();
    expect(health).not.toHaveProperty("features");
    expect(openView).not.toHaveBeenCalled();
  });
});

describe("incognito chats across views", { timeout: 60_000 }, () => {
  it("ends one only when the last view showing it leaves", () => {
    const { ctx } = boot("chat");
    const view = localViewFocusCell(ctx);
    const { sessionId } = ctx.doCreateSession(false, undefined, { incognito: true });
    view.switchTo(sessionId);
    // The window leaves; the view still shows it.
    ctx.doCreateSession();
    expect(ctx.sessionHost.get(sessionId)).toBeDefined();
    view.createSession();
    expect(ctx.sessionHost.get(sessionId)).toBeUndefined();
  });

  it("is not ended by the window while a phone shows it", () => {
    const { ctx } = boot("chat");
    const { sessionId } = ctx.doCreateSession(false, undefined, { incognito: true });
    const phone = phoneFocusCell(ctx);
    expect(phone.sessionId()).toBe(sessionId);
    ctx.doCreateSession();
    expect(phone.sessionId()).toBe(sessionId);
    phone.dispose();
  });
});
