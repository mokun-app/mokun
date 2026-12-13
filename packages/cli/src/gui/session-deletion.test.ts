import { mkdirSync, existsSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AgentStore,
  IpcServer,
  defaultSettings,
  getSessionsDir,
  saveSession,
  sessionStoredExists
} from "@mokun/runtime";
import { buildIpcServerDeps, type BuildIpcServerDepsExtras } from "./build-ipc-server-deps.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { UnsavedSessionStash } from "./unsaved-session-stash.js";
import { makeTempDirSync } from "@mokun/core/test-support";
import { ProjectContexts } from "./project-context.js";

const roots: string[] = [];
const servers: IpcServer[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.stop();
  vi.unstubAllEnvs();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** Every persisted byte of a session — record JSON + transcript rows. */
function persistedTranscript(id: string): string {
  const db = new DatabaseSync(path.join(getSessionsDir(), "sessions.db"), { readOnly: true });
  try {
    const row = db.prepare("SELECT record_json FROM sessions WHERE id = ?").get(id) as
      | { record_json: string }
      | undefined;
    const messages = db
      .prepare("SELECT message_json FROM messages WHERE session_id = ? ORDER BY seq")
      .all(id) as Array<{ message_json: string }>;
    return JSON.stringify(row) + messages.map((entry) => entry.message_json).join("");
  } finally {
    db.close();
  }
}

async function fixture() {
  const root = makeTempDirSync("mokun-delete-ipc-");
  roots.push(root);
  vi.stubEnv("HOME", root);
  const configDir = path.dirname(getSessionsDir());
  const workspaceRoot = path.join(configDir, "Chat Workspace");
  mkdirSync(workspaceRoot, { recursive: true });
  const store = new AgentStore({
    messages: [{ id: "m", role: "user", text: "hello", createdAt: 1, order: 1 }]
  });
  const doCreateSession = vi.fn();
  // Deleting a chat disposes its live scope first (its run is cancelled, L4).
  const transcriptAtDispose: boolean[] = [];
  const disposeSession = vi.fn(() => {
    transcriptAtDispose.push(sessionStoredExists("single"));
  });
  const ctx = {
    configDir,
    workspaceRoot,
    sessionsDir: path.join(root, "configured"),
    sessionId: "single",
    store,
    unsavedSessions: (() => {
      const stash = new UnsavedSessionStash();
      stash.keep({
        sessionId: "single",
        workspaceOverride: null,
        workingFolder: workspaceRoot,
        pins: { chatMcpServers: [] }
      });
      return stash;
    })(),
    doCreateSession,
    doSwitchSession: vi.fn(),
    disposeSession,
    projects: new ProjectContexts(
      { configDir, isChatMode: false, settings: defaultSettings },
      workspaceRoot
    ),
    // Only the focused chat is live here.
    sessionHost: {
      get: () => undefined,
      liveScopes: () => [],
      anyGenerating: () => false,
      hasFocus: () => false,
      onFocusChange: () => () => {},
      onFoldersChange: () => () => {},
      onActivityChange: () => () => {}
    }
  } as unknown as GuiRuntimeContext;
  saveSession(
    "single",
    { messages: store.getState().messages.map((message) => ({ ...message })) },
    defaultSettings,
    workspaceRoot
  );
  const transcript = path.join(getSessionsDir(), "single.json");
  const artifact = path.join(workspaceRoot, "chats", "single", "artifacts", "report.txt");
  mkdirSync(path.dirname(artifact), { recursive: true });
  writeFileSync(artifact, "report");
  const sidecar = path.join(ctx.sessionsDir, "single.events.jsonl");
  mkdirSync(ctx.sessionsDir, { recursive: true });
  writeFileSync(sidecar, "event");
  const deps = buildIpcServerDeps(ctx, {} as BuildIpcServerDepsExtras);
  const server = new IpcServer(deps);
  servers.push(server);
  const port = await server.start();
  const remove = async () => {
    const response = await fetch(`http://127.0.0.1:${port}/api/action`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Mokun-Token": server.getAuthToken() },
      body: JSON.stringify({ id: "request", method: "deleteSession", params: { id: "single" } })
    });
    return (await response.json()) as {
      result?: { success: boolean; error?: string };
      error?: { message: string };
    };
  };
  return {
    ctx,
    store,
    remove,
    transcript,
    artifact,
    sidecar,
    doCreateSession,
    disposeSession,
    transcriptAtDispose
  };
}

describe("session deletion over HTTP, processor, GUI dependency and runtime store", () => {
  it("completes once, drops the live chat without saving it back, and refocuses", async () => {
    const f = await fixture();
    expect(await f.remove()).toEqual({ id: "request", result: { success: true } });
    expect(sessionStoredExists("single")).toBe(false);
    expect(existsSync(f.artifact)).toBe(false);
    expect(existsSync(f.sidecar)).toBe(false);
    expect(f.disposeSession).toHaveBeenCalledWith("single");
    expect(f.ctx.unsavedSessions.peek("single")).toBeUndefined();
    expect(f.doCreateSession).toHaveBeenCalledOnce();
  });

  it("reports a sidecar failure without clearing active state and completes on retry", async () => {
    const f = await fixture();
    const before = persistedTranscript("single");
    rmSync(f.sidecar);
    mkdirSync(f.sidecar);
    expect((await f.remove()).result?.success).toBe(false);
    expect(persistedTranscript("single")).toBe(before);
    // Focus moved away first (never no focused chat); with nothing deleted
    // the chat comes back from its untouched record.
    expect(f.doCreateSession).toHaveBeenCalledOnce();
    expect(f.ctx.doSwitchSession).toHaveBeenCalledWith("single");
    expect(f.ctx.unsavedSessions.peek("single")).toBeDefined();
    rmSync(f.sidecar, { recursive: true });
    expect((await f.remove()).result?.success).toBe(true);
    expect(f.doCreateSession).toHaveBeenCalledTimes(2);
  });
  it("deleting a generating chat cancels it before its data goes (focus is not a run)", async () => {
    const f = await fixture();
    f.store.setState((state) => ({ ...state, generating: true }));
    expect((await f.remove()).result?.success).toBe(true);
    expect(f.transcriptAtDispose).toEqual([true]);
    expect(sessionStoredExists("single")).toBe(false);
  });

  it("a delete refused before anything was removed never stops the chat's run", async () => {
    const f = await fixture();
    f.store.setState((state) => ({ ...state, generating: true }));
    writeFileSync(f.transcript, "{ not a session");
    expect((await f.remove()).result?.success).toBe(false);
    expect(f.disposeSession).not.toHaveBeenCalled();
    expect(f.ctx.doSwitchSession).toHaveBeenCalledWith("single");
  });
});
