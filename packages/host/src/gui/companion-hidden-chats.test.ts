import { mkdirSync } from "node:fs";
import https from "node:https";
import path from "node:path";
import { WebSocket } from "ws";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IpcServer, createCompanionAccess, listSessions, saveSession } from "@mokun/runtime";

import { companionDoor, gatewayIpcDeps } from "./companion-gateway.js";
import { hiddenChatScreen } from "@mokun/runtime";
import { followCodeConversationIds } from "./companion-session-route.js";
import { startPhoneListener, type PhoneListener } from "./phone-listener.js";
import {
  createSessionHostFixture,
  GatedGateway,
  type SessionHostFixture
} from "./test-support/session-host-fixture.js";

const CHAT_PROJECT_ID = "fedcba9876543210";

const cleanups: Array<() => void> = [];
const fixtures: SessionHostFixture[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  for (const fixture of fixtures.splice(0)) fixture.ctx.sessionHost.shutdown();
  vi.unstubAllEnvs();
});

interface Reply {
  status: number;
  text: string;
  json: any;
}

/** A paired phone, the real gateway in front of the chat runtime's real phone listener. */
async function world(beforePhone: (fixture: SessionHostFixture) => Promise<void> = async () => {}) {
  const fixture = createSessionHostFixture(new GatedGateway(() => ({ content: "ok" })));
  fixtures.push(fixture);
  const { ctx, root: repo } = fixture;
  const chatRoot = path.join(ctx.configDir, "Chat Projects", "Projects", "notes");
  mkdirSync(chatRoot, { recursive: true });
  const say = (text: string) => ({ messages: [{ role: "user" as const, text, createdAt: 1 }] });
  saveSession("code-1", say("refactor the invented parser"), ctx.settings, repo);
  saveSession("chat-1", say("invented shopping list"), ctx.settings, chatRoot);
  (ctx as { isChatMode: boolean }).isChatMode = true;

  await beforePhone(fixture);

  const listener: PhoneListener = await startPhoneListener(ctx, { startProviderProbes: () => {} });
  cleanups.push(() => listener.stop());

  const { access, proxy } = companionDoor(createCompanionAccess(ctx.configDir), {
    codeChatIds: followCodeConversationIds(ctx.configDir),
    chatProjectId: CHAT_PROJECT_ID,
    wakeChat: () => {},
    findLease: (projectId, mode) =>
      mode === "chat" ? { port: listener.port, token: listener.token, projectId } : null,
    probe: async () => ({ ok: true, compatible: true })
  });
  const gateway = new IpcServer(
    gatewayIpcDeps({
      workspaceRoot: chatRoot,
      workspaceHash: CHAT_PROJECT_ID,
      buildHash: "test",
      configDir: ctx.configDir,
      access
    }),
    0,
    { clientAuthTier: "companion", companionAccess: access, routeExtension: proxy }
  );
  const port = await gateway.start();
  cleanups.push(() => gateway.stop());
  const { token } = access.redeemPairing(access.createPairing().code, "Test Phone")!;

  const request = (
    method: "GET" | "POST",
    url: string,
    body?: string,
    auth: string = token
  ): Promise<Reply> =>
    new Promise((resolve, reject) => {
      const req = https.request(
        {
          host: "127.0.0.1",
          port,
          method,
          path: url,
          rejectUnauthorized: false,
          headers: { "x-mokun-token": auth, "content-type": "application/json" }
        },
        (res) => {
          let text = "";
          res.on("data", (chunk) => (text += chunk));
          res.on("end", () => {
            const json = text.startsWith("{") ? JSON.parse(text) : null;
            resolve({ status: res.statusCode ?? 0, text, json });
          });
        }
      );
      req.on("error", reject);
      req.end(body);
    });
  const action = (method: string, params: unknown, sessionId?: string): Promise<Reply> =>
    request(
      "POST",
      "/api/action",
      JSON.stringify({ id: "r1", method, params, ...(sessionId ? { sessionId } : {}) })
    );
  const listed = async (): Promise<string[]> => {
    const reply = await action("listSessions", {});
    const rows = reply.json.result.sessions ?? reply.json.result;
    return (rows as Array<{ id: string }>).map((row) => row.id);
  };
  /** The phone's live stream: every frame it receives, in order. */
  const connect = async (): Promise<string[]> => {
    const socket = new WebSocket(`wss://127.0.0.1:${port}/`, {
      rejectUnauthorized: false,
      headers: { "x-mokun-token": token }
    });
    const frames: string[] = [];
    socket.on("message", (data) => frames.push(String(data)));
    cleanups.push(() => socket.terminate());
    await new Promise((resolve, reject) => socket.once("open", resolve).once("error", reject));
    return frames;
  };
  /** The Mac app flipping the switch, over the admin route. */
  const flip = (allow: boolean): Promise<Reply> =>
    request(
      "POST",
      "/api/companion/settings",
      JSON.stringify({ allowCodeChats: allow }),
      gateway.getAuthToken()
    );
  return {
    ctx,
    gateway: fixture.gateway,
    listener,
    access,
    action,
    request,
    listed,
    connect,
    flip
  };
}

const READS: Array<[string, (id: string) => unknown]> = [
  ["peekSession", (id) => ({ id })],
  ["exportSession", (id) => ({ id, format: "markdown" })],
  ["exportSession", (id) => ({ id: ` ${id} ` })],
  ["fetchOlderMessages", (id) => ({ id, beforeOrder: 1000 })],
  ["fetchTurnDetails", (id) => ({ id, turnId: "t1" })],
  ["fetchMessageDetails", (id) => ({ id, messageId: "m1" })]
];

describe("the chat runtime behind the gateway with code chats off", () => {
  it("leaves code chats out of the list and keeps ordinary chats", async () => {
    const { access, listed, action } = await world();
    expect(await listed()).toEqual(expect.arrayContaining(["chat-1", "code-1"]));
    access.setAllowCodeChats(false);
    const ids = await listed();
    expect(ids).toContain("chat-1");
    expect(ids).not.toContain("code-1");
    const peek = await action("peekSession", { id: "chat-1" });
    expect(peek.text).toContain("invented shopping list");
    const search = await action("searchEverything", { query: "invented" });
    expect(search.text).not.toContain("code-1");
    expect(search.text).not.toContain("refactor");
  });

  it("forwards no call that names a code chat and answers each as for a gone chat", async () => {
    const { ctx, access, action } = await world();
    access.setAllowCodeChats(false);
    const before = listSessions().find((meta) => meta.id === "code-1")!;
    const calls: Array<[string, unknown, string?]> = [
      ...READS.map(([method, params]): [string, unknown] => [method, params("code-1")]),
      ["switchSession", { id: "code-1" }],
      ["loadSession", { id: "code-1" }],
      ["renameSession", { id: "code-1", title: "renamed from the phone" }],
      ["setSessionPinned", { id: "code-1", pinned: true }],
      ["setSessionArchived", { id: "code-1", archived: true }],
      ["deleteSession", { id: "code-1" }],
      ["sendMessage", { text: "hi" }, "code-1"],
      ["updateComposerQueue", { id: "q1", text: "draft" }, "code-1"],
      ["attach", { name: "a.txt", data: "aGk=" }, "code-1"]
    ];
    const live = () => ctx.sessionHost.liveScopes().map((scope) => scope.sessionId);
    const liveBefore = live();
    for (const [method, params, sessionId] of calls) {
      const reply = await action(method, params, sessionId);
      expect(reply.status, method).toBe(404);
      expect(reply.json, method).toEqual({
        id: "r1",
        error: {
          code: 404,
          message: "Session code-1 is not open in this runtime",
          reason: "session_not_open"
        }
      });
    }
    expect(live()).toEqual(liveBefore);
    expect(
      listSessions()
        .map((meta) => meta.id)
        .sort()
    ).toEqual(["chat-1", "code-1"]);
    expect(listSessions().find((meta) => meta.id === "code-1")).toEqual(before);
  });

  it("streams nothing of a code chat with a running turn, and re-lists on the flip", async () => {
    // The code chat is running and on screen before the phone first looks.
    let run: Promise<unknown> = Promise.resolve();
    const { ctx, gateway, access, action, request, connect, flip } = await world(
      async (fixture) => {
        const { ctx } = fixture;
        fixture.gateway.hold("alpha");
        ctx.doSwitchSession("code-1");
        run = ctx.agentController.sendComposer("alpha secret question");
        await vi.waitFor(() => expect(ctx.store.getState().generating).toBe(true), 30_000);
      }
    );
    const frames = await connect();
    await vi.waitFor(() => expect(frames.join("")).toContain("alpha secret"), 10_000);

    await flip(false);
    await vi.waitFor(() => expect(frames).toContain('{"type":"sessionListUpdated"}'));
    frames.length = 0;
    // The window moves on; the code chat keeps running behind it.
    ctx.doSwitchSession("chat-1");
    await action("switchSession", { id: "chat-1" });
    await vi.waitFor(() => expect(frames.join("")).toContain("invented shopping list"), 10_000);
    const late = await connect();
    await vi.waitFor(() => expect(late.length).toBeGreaterThan(0));
    const state = await request("GET", "/api/state");
    for (const sent of [...frames, ...late, state.text]) {
      expect(sent).not.toContain("code-1");
      expect(sent).not.toContain("alpha secret");
    }
    gateway.release("alpha");
    await run;

    frames.length = 0;
    await flip(true);
    expect(access.allowCodeChats()).toBe(true);
    await vi.waitFor(() => expect(frames).toContain('{"type":"sessionListUpdated"}'));
  }, 60_000);

  it("serves no file of a code chat", async () => {
    const { access, request } = await world();
    access.setAllowCodeChats(false);
    const reply = await request("GET", "/api/artifacts/code-1/page.html");
    expect(reply.status).toBe(404);
  });

  it("follows the switch for a phone that stays connected", async () => {
    const { access, listed, action } = await world();
    expect((await action("peekSession", { id: "code-1" })).text).toContain("refactor");
    access.setAllowCodeChats(false);
    expect(await listed()).not.toContain("code-1");
    expect((await action("peekSession", { id: "code-1" })).text).not.toContain("refactor");
    access.setAllowCodeChats(true);
    expect(await listed()).toContain("code-1");
    expect((await action("peekSession", { id: "code-1" })).text).toContain("refactor");
  });
});

describe("hiddenChatScreen", () => {
  const screen = hiddenChatScreen(new Set(["code-1"]));
  const cleared = (value: unknown): unknown => JSON.parse(screen.cleared(JSON.stringify(value))!);
  const kept = { id: "chat-1", sessionId: "chat-1", title: "kept" };

  it("finds a hidden id in a path, a query, a value and a key", () => {
    expect(screen.namedByUrl("/api/artifacts/code%2D1/a.html")).toBe("code-1");
    expect(screen.namedByUrl("/api/browser-pane/frame?sessionId=code-1")).toBe("code-1");
    expect(screen.namedByUrl("/api/artifacts/chat-1/a.html")).toBeUndefined();
    expect(screen.namedByBody('{"params":{"target":{"fromSessionId":" code-1 "}}}')).toBe("code-1");
    expect(screen.namedByBody('{"params":{"byChat":{"code-1":true}}}')).toBe("code-1");
    expect(screen.namedByBody('{"params":{"ids":["chat-1"]}}')).toBeUndefined();
  });

  it.each([
    ["a list row", { id: "code-1", title: "secret" }],
    ["a search hit of a file", { kind: "artifact", id: "/invented/a.md", sessionId: "code-1" }],
    ["a bare id", "code-1"]
  ])("drops %s from a list", (_name, entry) => {
    expect(cleared({ result: { rows: [entry, kept] } })).toEqual({ result: { rows: [kept] } });
  });

  it("keeps a file of an ordinary chat that was copied from a code chat, without the reference", () => {
    const file = { projectId: "notes", sessionId: "chat-1", area: "session", path: "a.md" };
    const source = { kind: "chat", sessionId: "code-1", ref: "artifacts/a.md" };
    const entries = [
      { ...file, origin: { kind: "chat", sessionId: "code-1" } },
      { ...file, lineage: { source, upstream: source }, sourceSessionId: "code-1" },
      {
        projectId: "notes",
        area: "library",
        path: "library/a.md",
        sessionId: "code-1",
        sessionTitle: "secret title",
        origin: { kind: "chat", sessionId: "code-1" }
      }
    ];
    const without = { kind: "chat", ref: "artifacts/a.md" };
    expect(cleared({ result: { entries } })).toEqual({
      result: {
        entries: [
          file,
          { ...file, lineage: { source: without, upstream: without } },
          { projectId: "notes", area: "library", path: "library/a.md" }
        ]
      }
    });
  });

  it("never takes a row out of a shown chat's transcript, steps or delta", () => {
    const rows = [
      { id: "m1", role: "user", text: "hi" },
      {
        id: "m2",
        fromSession: { sessionId: "code-1", title: "secret title", hop: 1 },
        turnPresentation: { steps: [{ id: "s1", sessionId: "code-1" }] }
      }
    ];
    const kept = [rows[0], { id: "m2", turnPresentation: { steps: [{ id: "s1" }] } }];
    expect(cleared({ result: { messages: rows } })).toEqual({ result: { messages: kept } });
    expect(cleared({ data: { messagesDelta: { upsert: rows } } })).toEqual({
      data: { messagesDelta: { upsert: kept } }
    });
  });

  it("drops the key of a map by chat and a field that names one", () => {
    expect(
      cleared({
        data: {
          sessionActivity: { "code-1": { status: "running" }, "chat-1": { status: "idle" } },
          unseenCompletions: ["code-1", "chat-1"],
          lastSessionId: "code-1"
        }
      })
    ).toEqual({
      data: { sessionActivity: { "chat-1": { status: "idle" } }, unseenCompletions: ["chat-1"] }
    });
  });

  it("withholds a snapshot, patch or result of a hidden chat whole", () => {
    for (const document of [
      { sessionId: "code-1", messages: ["secret"] },
      { type: "state", data: { sessionId: "code-1", messages: ["secret"] } },
      { type: "statePatch", sessionId: "code-1", data: { streamingText: "secret" } },
      { id: "r1", result: { sessionId: "code-1", content: "secret" } }
    ]) {
      expect(screen.cleared(JSON.stringify(document))).toBeNull();
    }
    expect(screen.cleared("not json")).toBeNull();
  });
});
