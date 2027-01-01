import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  completePermissionAsk,
  getSessionsDir,
  loadSession,
  renameSession,
  saveSession,
  sessionStoredRevision,
  type ChatCompletionRequest
} from "@mokun/runtime";

import { IpcServer, projectSessionActivity } from "@mokun/runtime";

import { buildIpcServerDeps, type BuildIpcServerDepsExtras } from "./build-ipc-server-deps.js";
import { parkPermissionAskDialog } from "@mokun/runtime";
import { setupCrossProcessSessionWatch } from "./session-store-watch.js";
import { patchLiveSessionPins } from "./session-pins-wiring.js";
import {
  createSessionHostFixture,
  GatedGateway,
  type ScriptedReply,
  type SessionHostFixture,
  userText
} from "./test-support/session-host-fixture.js";

const fixtures: SessionHostFixture[] = [];
const servers: IpcServer[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.stop();
  for (const fixture of fixtures.splice(0)) fixture.ctx.sessionHost.shutdown();
  vi.unstubAllEnvs();
});

/** Plain text reply naming the question it answers. */
const echo = (request: ChatCompletionRequest): ScriptedReply => ({
  content: `reply to ${userText(request).match(/(alpha|beta)/)?.[1] ?? "?"}`
});

function boot(reply: (request: ChatCompletionRequest) => ScriptedReply): SessionHostFixture {
  const fixture = createSessionHostFixture(new GatedGateway(reply));
  fixtures.push(fixture);
  return fixture;
}

async function until(condition: () => boolean): Promise<void> {
  for (let i = 0; i < 3_000 && !condition(); i++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  expect(condition()).toBe(true);
}

function texts(fixture: SessionHostFixture, sessionId: string): string[] {
  const scope = fixture.ctx.sessionHost.get(sessionId);
  const messages = scope
    ? scope.store.getState().messages
    : (loadSession(sessionId)?.messages ?? []);
  return messages.map((m) => `${m.role}:${m.text}`);
}

// Real controllers: the first submit of a worker warms the intent embeddings.
describe("SessionHost — concurrent conversations in one runtime", { timeout: 60_000 }, () => {
  it("focusing another chat never cancels a running one; each run lands in its own store", async () => {
    const fixture = boot(echo);
    const { ctx, gateway } = fixture;
    const chatA = ctx.sessionId;
    gateway.hold("alpha");
    const runA = ctx.agentController.sendComposer("alpha question");
    await until(() => ctx.store.getState().generating);

    const { sessionId: chatB } = ctx.doCreateSession();
    expect(ctx.sessionId).toBe(chatB);
    const scopeA = ctx.sessionHost.get(chatA);
    expect(scopeA?.store.getState().generating).toBe(true);

    await ctx.agentController.sendComposer("beta question");
    expect(texts(fixture, chatB), ctx.store.getState().generationNotice).toContain(
      "assistant:reply to beta"
    );
    // The settled run reports its outcome on the activity row (notifications).
    expect(projectSessionActivity([ctx.store])[chatB]?.outcome).toBe("completed");
    expect(projectSessionActivity([ctx.store, scopeA!.store])[chatA]?.outcome).toBeUndefined();

    gateway.release("alpha");
    await runA;
    expect(scopeA?.store.getState().messages.map((m) => m.text)).toContain("reply to alpha");
    expect(scopeA?.store.getState().messages.map((m) => m.text)).not.toContain("reply to beta");
    expect(texts(fixture, chatB)).not.toContain("assistant:reply to alpha");
  });

  it("a background chat that finishes is saved and released; the focused one stays live", async () => {
    const fixture = boot(echo);
    const { ctx, gateway } = fixture;
    const chatA = ctx.sessionId;
    gateway.hold("alpha");
    const runA = ctx.agentController.sendComposer("alpha question");
    await until(() => ctx.store.getState().generating);
    const { sessionId: chatB } = ctx.doCreateSession();

    gateway.release("alpha");
    await runA;
    await until(() => ctx.sessionHost.get(chatA) === undefined);
    expect(loadSession(chatA)?.messages.map((m) => m.text)).toContain("reply to alpha");
    expect(ctx.sessionHost.get(chatB)).toBeDefined();

    // Reopening it restores the finished conversation from disk.
    ctx.doSwitchSession(chatA);
    expect(ctx.store.getState().messages.map((m) => m.text)).toContain("reply to alpha");
  });

  it("a released chat reopens with the shell grants it had learned", async () => {
    const fixture = boot(echo);
    const { ctx, gateway } = fixture;
    const chatA = ctx.sessionId;
    gateway.hold("alpha");
    const runA = ctx.agentController.sendComposer("alpha question");
    await until(() => ctx.store.getState().generating);
    const env = "/Users/alice/projects/demo/.env";
    ctx.sessionHost
      .get(chatA)!
      .shellGrants.noteDenied(
        { credentialFiles: [env], hosts: [] },
        "venv/bin/python manage.py check"
      );
    const { sessionId: chatB } = ctx.doCreateSession();
    gateway.release("alpha");
    await runA;
    await until(() => ctx.sessionHost.get(chatA) === undefined);

    ctx.doSwitchSession(chatA);
    const reopened = ctx.sessionHost.get(chatA)!.shellGrants;
    expect(reopened.pending("venv/bin/python manage.py test events").credentialFiles).toEqual([
      env
    ]);
    expect(reopened.claimSandboxFirst("venv/bin/python manage.py test events")).toBe(false);
    // Another chat of the runtime never saw the denial.
    expect(
      ctx.sessionHost.get(chatB)!.shellGrants.pending("venv/bin/python manage.py check")
    ).toEqual({
      credentialFiles: [],
      hosts: []
    });
  });

  it("tool writes and checkpoint runs of concurrent chats stay in their own conversation", async () => {
    const fixture = boot((request) => {
      if (request.messages.some((m) => m.role === "tool")) return { content: "done" };
      const name = userText(request).match(/(alpha|beta)/)?.[1] ?? "x";
      return {
        toolCall: { name: "workspace_create", args: { path: `${name}.txt`, content: name } }
      };
    });
    const { ctx, gateway, root } = fixture;
    const chatA = ctx.sessionId;
    const scopeA = ctx.sessionHost.focused;
    gateway.hold("alpha");
    const runA = ctx.agentController.sendComposer("alpha task");
    await until(() => ctx.store.getState().generating);
    ctx.doCreateSession();
    const scopeB = ctx.sessionHost.focused;
    const runB = ctx.agentController.sendComposer("beta task");
    gateway.release("alpha");
    await Promise.all([runA, runB]);

    expect(existsSync(path.join(root, "alpha.txt"))).toBe(true);
    expect(existsSync(path.join(root, "beta.txt"))).toBe(true);
    const runFiles = (scope: typeof scopeA) =>
      scope.checkpointManager
        .listRuns()
        .flatMap((run) => scope.checkpointManager.listRunFiles(run.runId).map((f) => f.relPath));
    expect(runFiles(scopeB)).toEqual(["beta.txt"]);
    // A finished in the background and was released; its runs stay its own.
    await until(() => ctx.sessionHost.get(chatA) === undefined);
    expect(runFiles(scopeA)).toEqual(["alpha.txt"]);
  });

  it("a permission asked in a background chat keeps it live and stays answerable after focusing it", async () => {
    const fixture = boot(echo);
    const { ctx } = fixture;
    const chatA = ctx.sessionId;
    const scopeA = ctx.sessionHost.focused;
    const answer = parkPermissionAskDialog(scopeA, {
      toolCallId: "call-1",
      prompt: {
        toolName: "shell_exec",
        displayReason: "run a command",
        commandSegments: [],
        suggestedPrefixes: []
      } as never
    });
    ctx.doCreateSession();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(ctx.sessionHost.get(chatA)).toBe(scopeA);

    ctx.doSwitchSession(chatA);
    completePermissionAsk(ctx.store, true);
    await expect(answer).resolves.toMatchObject({ allowed: true });
  });

  it("a background chat whose pull request waits for the user stays live until it is opened", async () => {
    const { ctx } = boot(echo);
    const chatA = ctx.sessionId;
    const scopeA = ctx.sessionHost.focused;
    const letGo = ctx.sessionHost.hold(chatA);
    ctx.doCreateSession();
    scopeA.store.setState((prev) => ({
      ...prev,
      pullRequestWaits: { id: "w1", number: 42, news: "ready" }
    }));
    letGo();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(ctx.sessionHost.get(chatA)).toBe(scopeA);

    ctx.doSwitchSession(chatA);
    ctx.doCreateSession();
    await until(() => ctx.sessionHost.get(chatA) === undefined);
  });
});

describe("IPC over several live conversations (Phase 4)", { timeout: 60_000 }, () => {
  it("an action naming a background chat runs there; sessionActivity shows every live chat", async () => {
    const fixture = boot(echo);
    const { ctx, gateway } = fixture;
    const deps = buildIpcServerDeps(ctx, {} as BuildIpcServerDepsExtras);
    const server = new IpcServer(deps);
    servers.push(server);
    const port = await server.start();
    const call = async (method: string, params: unknown, sessionId?: string) => {
      const response = await fetch(`http://127.0.0.1:${port}/api/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Mokun-Token": server.getAuthToken() },
        body: JSON.stringify({ id: "r", method, params, ...(sessionId ? { sessionId } : {}) })
      });
      return (await response.json()) as { result?: unknown; error?: { message: string } };
    };

    const chatA = ctx.sessionId;
    gateway.hold("alpha");
    await call("sendMessage", { text: "alpha question" }, chatA);
    await until(() => ctx.sessionHost.get(chatA)?.store.getState().generating === true);
    const { sessionId: chatB } = ctx.doCreateSession();

    const activity = projectSessionActivity(deps.liveSessionStores!());
    expect(activity[chatA]?.generating).toBe(true);
    expect(activity[chatB]?.generating).toBe(false);

    // Cancel addressed to the background chat stops IT, not the focused one.
    expect((await call("cancel", {}, chatA)).error).toBeUndefined();
    await until(() => ctx.sessionHost.get(chatA) === undefined);
    expect(ctx.sessionId).toBe(chatB);
    gateway.release("alpha");

    expect((await call("sendMessage", { text: "x" }, "chat-gone")).error?.message).toMatch(
      /not open/
    );
  });
});

describe("SessionHost — review fixes", { timeout: 60_000 }, () => {
  it("a reopened chat's working folder is watched once the chat is live", () => {
    const fixture = boot(echo);
    const { ctx } = fixture;
    const liveWhenNotified: boolean[] = [];
    (ctx as { projectKnowledgeFreshness?: unknown }).projectKnowledgeFreshness = {
      sourcesChanged: () => liveWhenNotified.push(ctx.sessionHost.get("with-folder") !== undefined)
    };
    ctx.unsavedSessions.keep({
      sessionId: "with-folder",
      workspaceOverride: null,
      workingFolder: fixture.root,
      pins: { chatMcpServers: [] }
    });
    ctx.doSwitchSession("with-folder");
    expect(liveWhenNotified).toContain(true);
    expect(liveWhenNotified).not.toContain(false);
  });

  it("deleting the focused chat over IPC never leaves the runtime without a focused chat", async () => {
    const fixture = boot(echo);
    const { ctx } = fixture;
    await ctx.agentController.sendComposer("alpha question");
    const deleted = ctx.sessionId;
    const deps = buildIpcServerDeps(ctx, {} as BuildIpcServerDepsExtras);
    const removal = deps.deleteSession!(deleted);
    // Mid-delete (awaiting the data cleanup) the wire still has a focused store.
    expect(deps.store.getState().sessionId).not.toBe(deleted);
    expect((await removal).ok).toBe(true);
    expect(ctx.sessionHost.get(deleted)).toBeUndefined();
    expect(loadSession(deleted)).toBeNull();
  });

  it("a crash marker of a peer still running the chat is left alone; a dead writer's is surfaced", () => {
    const fixture = boot(echo);
    const { ctx, root } = fixture;
    for (const id of ["peer-live", "peer-dead"]) {
      saveSession(
        id,
        { messages: [{ role: "user", text: "hi", createdAt: 1 }] },
        ctx.settings,
        root
      );
    }
    const marker = (id: string) => `${getSessionsDir()}/.crash-marker-${id}`;
    writeFileSync(marker("peer-live"), JSON.stringify({ startedAt: 1, pid: process.ppid }));
    writeFileSync(marker("peer-dead"), JSON.stringify({ startedAt: 1, pid: 2_147_483_000 }));

    ctx.doSwitchSession("peer-live");
    expect(ctx.store.getState().messages.some((m) => m.noticeKind === "run_interrupted")).toBe(
      false
    );
    expect(existsSync(marker("peer-live"))).toBe(true);

    ctx.doSwitchSession("peer-dead");
    expect(ctx.store.getState().messages.some((m) => m.noticeKind === "run_interrupted")).toBe(
      true
    );
    expect(existsSync(marker("peer-dead"))).toBe(false);
  });

  it("opening an old chat and leaving it keeps its sidebar position", async () => {
    const fixture = boot(echo);
    const { ctx, root } = fixture;
    // Written before chats carried a pick: opening it stamps the pick it now
    // runs on. That record normalization is not conversation activity.
    saveSession(
      "old-chat",
      {
        messages: [
          { role: "user", text: "old question", createdAt: 1 },
          { role: "assistant", text: "old answer", createdAt: 2 }
        ]
      },
      ctx.settings,
      root
    );
    const before = loadSession("old-chat")?.updatedAt;

    await new Promise((resolve) => setTimeout(resolve, 5));
    ctx.doSwitchSession("old-chat");
    ctx.doCreateSession();
    await until(() => ctx.sessionHost.get("old-chat") === undefined);
    expect(loadSession("old-chat")).toMatchObject({
      activeModel: expect.any(String),
      updatedAt: before
    });
  });

  it("saving composer pins records this process's own write (no peer-sync reload)", async () => {
    const fixture = boot(echo);
    const { ctx } = fixture;
    await ctx.agentController.sendComposer("alpha question");
    ctx.saveCurrentSession();
    const scope = ctx.sessionHost.focused;
    patchLiveSessionPins(ctx, scope, { chatMcpServers: ["github"] });
    expect(scope.syncedRevision).toBe(sessionStoredRevision(scope.sessionId));
  });
  it("MCP pins are the chat's own: saved with it, absent in a new chat", async () => {
    const fixture = boot(echo);
    const { ctx } = fixture;
    await ctx.agentController.sendComposer("alpha question");
    ctx.saveCurrentSession();
    const scope = ctx.sessionHost.focused;
    patchLiveSessionPins(ctx, scope, { chatMcpServers: ["github"] });
    expect(scope.pins).toEqual({ chatMcpServers: ["github"] });
    expect(loadSession(scope.sessionId)?.chatMcpServers).toEqual(["github"]);

    const { sessionId } = ctx.doCreateSession();
    expect(ctx.sessionHost.get(sessionId)?.pins.chatMcpServers).toEqual([]);
  });
});

describe("SessionHost — a failed background run stays visible", { timeout: 60_000 }, () => {
  it("keeps a background chat whose run failed until it was focused once", async () => {
    const fixture = boot((request) =>
      userText(request).includes("alpha") ? { fail: "provider exploded" } : { content: "ok" }
    );
    const { ctx, gateway } = fixture;
    const chatA = ctx.sessionId;
    gateway.hold("alpha");
    const runA = ctx.agentController.sendComposer("alpha question");
    await until(() => ctx.store.getState().generating);
    const { sessionId: chatB } = ctx.doCreateSession();
    gateway.release("alpha");
    await runA;
    await new Promise((resolve) => setTimeout(resolve, 20));

    const scopeA = ctx.sessionHost.get(chatA);
    expect(scopeA?.store.getState().generationPhase).toBe("failed");
    expect(projectSessionActivity([scopeA!.store])[chatA]?.outcome).toBe("failed");

    // Seen once, then left: it goes like any idle chat.
    ctx.doSwitchSession(chatA);
    ctx.doSwitchSession(chatB);
    await until(() => ctx.sessionHost.get(chatA) === undefined);
  });
});

describe(
  "SessionHost — a completed background run is unseen until opened",
  { timeout: 60_000 },
  () => {
    it("lists the released chat as an unseen completion until it is focused", async () => {
      const fixture = boot(echo);
      const { ctx, gateway } = fixture;
      const chatA = ctx.sessionId;
      gateway.hold("alpha");
      const runA = ctx.agentController.sendComposer("alpha question");
      await until(() => ctx.store.getState().generating);
      const { sessionId: chatB } = ctx.doCreateSession();
      gateway.release("alpha");
      await runA;
      await until(() => ctx.sessionHost.get(chatA) === undefined);

      // Released like any idle chat, yet still marked done for the sidebar.
      expect(ctx.sessionHost.unseenCompletions()).toEqual([chatA]);

      ctx.doSwitchSession(chatA);
      expect(ctx.sessionHost.unseenCompletions()).toEqual([]);
      ctx.doSwitchSession(chatB);
      expect(ctx.sessionHost.unseenCompletions()).toEqual([]);
    });

    it("tells the clients with the update that releases the chat", async () => {
      const fixture = boot(echo);
      const { ctx, gateway } = fixture;
      const chatA = ctx.sessionId;
      gateway.hold("alpha");
      const runA = ctx.agentController.sendComposer("alpha question");
      await until(() => ctx.store.getState().generating);
      ctx.doCreateSession();
      let told: string[] = [];
      ctx.sessionHost.onActivityChange(() => {
        told = ctx.sessionHost.unseenCompletions();
      });
      gateway.release("alpha");
      await runA;
      await until(() => ctx.sessionHost.get(chatA) === undefined);
      expect(told).toEqual([chatA]);
    });

    it("does not mark a run that completed while its chat was focused", async () => {
      const fixture = boot(echo);
      const { ctx } = fixture;
      await ctx.agentController.sendComposer("alpha question");
      await until(() => !ctx.store.getState().generating);
      expect(ctx.sessionHost.unseenCompletions()).toEqual([]);
    });
  }
);

describe("SessionHost — an unsaved chat keeps what the user set on it", { timeout: 60_000 }, () => {
  it("a project chat left before its first message reopens in its project, with folder and pins", async () => {
    const fixture = boot(echo);
    const { ctx, root } = fixture;
    const { sessionId: empty } = ctx.doCreateSession(false, "/projects/marketing");
    const scope = ctx.sessionHost.focused;
    scope.workingFolder = root;
    scope.pins = { chatMcpServers: ["github"] };

    // Leaving it idle and empty disposes it (no session file yet) ...
    ctx.doCreateSession();
    await until(() => ctx.sessionHost.get(empty) === undefined);
    expect(loadSession(empty)).toBeNull();

    // ... and reopening it brings everything back.
    ctx.doSwitchSession(empty);
    const reopened = ctx.sessionHost.focused;
    expect(reopened.workspaceOverride).toBe("/projects/marketing");
    expect(reopened.workingFolder).toBe(root);
    expect(reopened.pins.chatMcpServers).toEqual(["github"]);
    expect(ctx.unsavedSessions.peek(empty)).toBeUndefined();
  });
});

describe("SessionHost — cross-process watch vs. the first autosave", { timeout: 60_000 }, () => {
  it("a new chat whose run ends before its first save is kept, saved, and only then peer-deletable", async () => {
    const fixture = boot(echo);
    const { ctx } = fixture;
    const listBroadcasts = vi.fn();
    (ctx as { ipcServer: unknown }).ipcServer = {
      broadcastSessionListUpdated: listBroadcasts,
      broadcastState: () => {}
    };
    // The watch is chat-only; the fixture is a code runtime otherwise.
    ctx.isChatMode = true;
    setupCrossProcessSessionWatch(ctx, ctx.sessionsDir);
    ctx.isChatMode = false;

    const chat = ctx.sessionId;
    await ctx.agentController.sendComposer("alpha question");
    // The run is over, its first autosave (800 ms debounce) still pending.
    expect(loadSession(chat)).toBeNull();
    const transcript = texts(fixture, chat);
    expect(transcript).toContain("assistant:reply to alpha");
    writeFileSync(path.join(ctx.sessionsDir, `${chat}.events.jsonl`), "{}\n");
    await until(() => listBroadcasts.mock.calls.length > 0 && loadSession(chat) !== null);

    expect(ctx.sessionId).toBe(chat);
    expect(texts(fixture, chat)).toEqual(transcript);
    expect(loadSession(chat)?.messages.map((m) => `${m.role}:${m.text}`)).toEqual(transcript);

    // Saved once, a vanished row is a peer delete: dropped, not written back.
    const peer = new DatabaseSync(path.join(getSessionsDir(), "sessions.db"));
    peer.prepare("DELETE FROM sessions WHERE id = ?").run(chat);
    peer.close();
    await until(() => ctx.sessionHost.get(chat) === undefined);
    expect(ctx.sessionId).not.toBe(chat);
    expect(loadSession(chat)).toBeNull();
  });
});

describe("SessionHost — a code runtime hears a peer runtime's chats", { timeout: 60_000 }, () => {
  it("re-broadcasts the session list when another process writes the store", async () => {
    const { ctx } = boot(echo);
    const listBroadcasts = vi.fn();
    (ctx as { ipcServer: unknown }).ipcServer = {
      broadcastSessionListUpdated: listBroadcasts,
      broadcastState: () => {}
    };
    expect(ctx.isChatMode).toBe(false);
    setupCrossProcessSessionWatch(ctx, ctx.sessionsDir);

    // A sibling workspace's runtime (bench driver, agent, phone) saves its chat.
    // It keeps saving, as a running chat does: a directory watcher armed a moment
    // earlier may miss a single first write under load.
    const peerLog = path.join(ctx.sessionsDir, "peer-chat.events.jsonl");
    for (let save = 0; save < 50 && listBroadcasts.mock.calls.length === 0; save++) {
      writeFileSync(peerLog, `{"save":${save}}\n`);
      await new Promise((resolve) => setTimeout(resolve, 600));
    }
    expect(listBroadcasts).toHaveBeenCalled();
  });
});

describe("SessionHost — cross-process watch vs. our own writes", { timeout: 60_000 }, () => {
  async function watchedSavedChat() {
    const fixture = boot(echo);
    const { ctx } = fixture;
    const listBroadcasts = vi.fn();
    (ctx as { ipcServer: unknown }).ipcServer = {
      broadcastSessionListUpdated: listBroadcasts,
      broadcastState: () => {}
    };
    ctx.isChatMode = true;
    setupCrossProcessSessionWatch(ctx, ctx.sessionsDir);
    ctx.isChatMode = false;
    const chat = ctx.sessionId;
    await ctx.agentController.sendComposer("alpha question");
    await until(() => loadSession(chat) !== null);
    // Let the first autosave's watcher echo settle before the scenario starts.
    await until(() => listBroadcasts.mock.calls.length > 0);
    const scope = ctx.sessionHost.get(chat)!;
    return { ctx, chat, scope, listBroadcasts };
  }

  it("a rename of the live chat is not adopted as a peer's write", async () => {
    const { chat, scope, listBroadcasts } = await watchedSavedChat();
    const ids = scope.store.getState().messages.map((m) => m.id);
    scope.store.setState((prev) => ({ ...prev, activeModel: "picked-model" }));
    const seen = listBroadcasts.mock.calls.length;

    expect(renameSession(chat, "Renamed chat")).toBe(true);
    await until(() => listBroadcasts.mock.calls.length > seen);
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(scope.syncedRevision).toBe(sessionStoredRevision(chat));
    expect(scope.store.getState().activeModel).toBe("picked-model");
    expect(scope.store.getState().messages.map((m) => m.id)).toEqual(ids);
  });

  it("keeps an unsaved model pick when a peer advances the chat", async () => {
    const { chat, scope, listBroadcasts } = await watchedSavedChat();
    scope.store.setState((prev) => ({ ...prev, activeModel: "picked-model" }));
    const seen = listBroadcasts.mock.calls.length;

    const stored = loadSession(chat)!;
    saveSession(
      chat,
      {
        messages: [
          ...stored.messages,
          { role: "user", text: "peer follow-up", createdAt: Date.now() + 10_000 }
        ]
      },
      stored.settings,
      stored.workspaceRoot
    );
    await until(() => listBroadcasts.mock.calls.length > seen);
    await until(() => scope.store.getState().messages.some((m) => m.text === "peer follow-up"));

    expect(scope.store.getState().activeModel).toBe("picked-model");
    expect(scope.dirty).toBe(true);
  });
});
