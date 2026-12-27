import { PassThrough } from "node:stream";

import { Client, type Transport } from "@modelcontextprotocol/client";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { SessionData, SessionMeta } from "../sessions/session-store.js";
import type { SessionActivity } from "../agent/session/session-activity.js";
import { APP_NOT_RUNNING, MokunMcpBackend, type MokunMcpBackendDeps } from "./mokun-mcp-backend.js";
import { serveMokunMcpStdio } from "./mokun-mcp-server.js";
import { MOKUN_MCP_TOOLS } from "./mokun-mcp-tools.js";

const TOKEN = "secret-ipc-token-123";

/** Line-framed JSON-RPC over a pair of streams — the client half of a stdio pipe. */
class StreamClientTransport implements Transport {
  onmessage?: Transport["onmessage"];
  onclose?: () => void;
  onerror?: (error: Error) => void;
  private buffer = "";
  constructor(
    private readonly input: PassThrough,
    private readonly output: PassThrough
  ) {}
  async start(): Promise<void> {
    this.input.setEncoding("utf8");
    this.input.on("data", (chunk: string) => {
      this.buffer += chunk;
      let newline = this.buffer.indexOf("\n");
      while (newline >= 0) {
        const line = this.buffer.slice(0, newline).trim();
        this.buffer = this.buffer.slice(newline + 1);
        if (line) this.onmessage?.(JSON.parse(line));
        newline = this.buffer.indexOf("\n");
      }
    });
  }
  async send(message: unknown): Promise<void> {
    this.output.write(`${JSON.stringify(message)}\n`);
  }
  async close(): Promise<void> {
    this.output.end();
    this.onclose?.();
  }
}

interface FakeChat {
  activity: SessionActivity;
  messages: Array<{ role: string; text: string; createdAt: number }>;
}

/** An in-process stand-in for a running runtime's IPC (`/api/state`, `/api/action`). */
function fakeRuntime(options: { replyAfterPolls: number }) {
  const chats = new Map<string, FakeChat>();
  const calls: Array<{ method: string; params: unknown; sessionId?: string }> = [];
  let focused = "focused-chat";
  let statePolls = 0;
  let pending: { id: string; text: string } | null = null;
  const idle = (): SessionActivity => ({
    status: "idle",
    generating: false,
    phase: "idle",
    pendingPermission: false,
    pendingUserInput: false
  });
  const fetchImpl = async (url: string, init?: RequestInit): Promise<Response> => {
    const headers = new Headers(init?.headers);
    if (headers.get("X-Mokun-Token") !== TOKEN) return new Response("{}", { status: 401 });
    if (url.endsWith("/api/state")) {
      statePolls += 1;
      if (pending && statePolls > options.replyAfterPolls) {
        const chat = chats.get(pending.id)!;
        chat.messages.push({ role: "user", text: pending.text, createdAt: Date.now() });
        chat.messages.push({
          role: "assistant",
          text: `answer to ${pending.text}`,
          createdAt: Date.now()
        });
        chat.activity = idle();
        pending = null;
      }
      const sessionActivity = Object.fromEntries(
        [...chats].map(([id, chat]) => [id, chat.activity])
      );
      return Response.json({ sessionId: focused, workspaceRoot: "/chat-space", sessionActivity });
    }
    const body = JSON.parse(String(init?.body)) as {
      method: string;
      params?: unknown;
      sessionId?: string;
    };
    calls.push({
      method: body.method,
      params: body.params,
      ...(body.sessionId ? { sessionId: body.sessionId } : {})
    });
    const result = (() => {
      switch (body.method) {
        case "createSession": {
          const id = `new-${chats.size + 1}`;
          if ((body.params as { background?: boolean })?.background !== true) focused = id;
          chats.set(id, { activity: idle(), messages: [] });
          return { sessionId: id };
        }
        case "sendMessage": {
          const chat = chats.get(body.sessionId!)!;
          chat.activity = { ...idle(), generating: true, phase: "working" };
          pending = { id: body.sessionId!, text: (body.params as { text: string }).text };
          statePolls = 0;
          return { success: true, queued: false };
        }
        case "peekSession":
          return {
            success: true,
            messages: chats.get((body.params as { id: string }).id)?.messages ?? []
          };
        case "switchSession":
          focused = (body.params as { id: string }).id;
          return { success: true };
        default:
          throw new Error(`unexpected ${body.method}`);
      }
    })();
    return Response.json({ id: "x", result });
  };
  return { chats, calls, fetchImpl, focused: () => focused };
}

const stored: SessionMeta[] = [
  {
    id: "saved-1",
    title: "Release notes",
    updatedAt: 1_700_000_000_000,
    messageCount: 2,
    projectName: "Mokun Chat"
  }
];
const storedRecord = {
  id: "saved-1",
  title: "Release notes",
  messages: [
    { role: "user", text: "draft release notes", createdAt: 1 },
    { role: "tool", text: "read CHANGELOG.md", toolName: "read_file", createdAt: 2 },
    { role: "assistant", text: "Here is the draft.", createdAt: 3 }
  ]
} as unknown as SessionData;

function backend(overrides: Partial<MokunMcpBackendDeps>): MokunMcpBackend {
  return new MokunMcpBackend({
    discoverRuntimes: async () => [],
    hashWorkspace: (root) => `hash:${root}`,
    runTask: async () => ({ outcome: "completed", exitCode: 0, result: "ok", timedOut: false }),
    searchMemory: async () => [],
    listStoredSessions: () => stored,
    readStoredSession: (id) => (id === "saved-1" ? storedRecord : null),
    sleep: async () => {},
    pollIntervalMs: 1,
    ...overrides
  });
}

const handles: Array<{ close(): Promise<void> }> = [];
afterEach(async () => {
  for (const handle of handles.splice(0)) await handle.close();
});

async function connect(server: MokunMcpBackend, mode: "legacy" | "auto" = "legacy") {
  const clientToServer = new PassThrough();
  const serverToClient = new PassThrough();
  handles.push(
    serveMokunMcpStdio(server, {
      transport: new StdioServerTransport(clientToServer, serverToClient)
    })
  );
  const client = new Client(
    { name: "test-agent", version: "1.0.0" },
    { versionNegotiation: { mode } }
  );
  await client.connect(new StreamClientTransport(serverToClient, clientToServer));
  handles.push({ close: () => client.close() });
  return client;
}

function textOf(result: unknown): string {
  const content = (result as { content: Array<{ type: string; text: string }> }).content;
  return content.map((part) => part.text).join("\n");
}

describe("mokun mcp — tool catalog", () => {
  it("offers the fixed five tools with correct annotations and closed schemas", () => {
    expect(MOKUN_MCP_TOOLS.map((tool) => tool.name)).toEqual([
      "mokun_list_chats",
      "mokun_read_chat",
      "mokun_send_message",
      "mokun_run_task",
      "mokun_search_memory"
    ]);
    const byName = Object.fromEntries(MOKUN_MCP_TOOLS.map((tool) => [tool.name, tool]));
    for (const name of ["mokun_list_chats", "mokun_read_chat", "mokun_search_memory"]) {
      expect(byName[name]!.annotations).toMatchObject({
        readOnlyHint: true,
        destructiveHint: false
      });
    }
    for (const name of ["mokun_send_message", "mokun_run_task"]) {
      expect(byName[name]!.annotations).toMatchObject({
        readOnlyHint: false,
        destructiveHint: true
      });
    }
    for (const tool of MOKUN_MCP_TOOLS) {
      expect(tool.inputSchema.additionalProperties).toBe(false);
      for (const key of tool.inputSchema.required ?? []) {
        expect(tool.inputSchema.properties[key]).toBeDefined();
      }
    }
    // No permission mode that would skip asks is offered to another agent.
    expect(byName.mokun_run_task!.inputSchema.properties.permissionMode!.enum).toEqual([
      "ask",
      "accept-edits",
      "plan"
    ]);
  });
});

describe("mokun mcp — stdio round trip", () => {
  it.each(["legacy", "auto"] as const)(
    "lists the tools over stdio (%s handshake)",
    async (mode) => {
      const client = await connect(backend({}), mode);
      const { tools } = await client.listTools();
      expect(tools.map((tool) => tool.name)).toHaveLength(5);
      expect(tools.find((tool) => tool.name === "mokun_read_chat")?.annotations?.readOnlyHint).toBe(
        true
      );
    }
  );

  it("without the app: lists and reads stored chats, refuses to send", async () => {
    const client = await connect(backend({}));
    const list = JSON.parse(
      textOf(await client.callTool({ name: "mokun_list_chats", arguments: {} }))
    );
    expect(list.appRunning).toBe(false);
    expect(list.chats[0]).toMatchObject({ id: "saved-1", title: "Release notes", status: "idle" });

    const read = JSON.parse(
      textOf(
        await client.callTool({ name: "mokun_read_chat", arguments: { sessionId: "saved-1" } })
      )
    );
    expect(read.transcript).toContain("## User\ndraft release notes");
    expect(read.transcript).toContain("[Tool step]");
    expect(read.transcript).toContain("## Mokun\nHere is the draft.");

    const send = await client.callTool({ name: "mokun_send_message", arguments: { text: "hi" } });
    expect(send.isError).toBe(true);
    expect(textOf(send)).toBe(APP_NOT_RUNNING);
  });

  it("sends to a new background chat and waits for the reply; the window keeps its chat", async () => {
    const runtime = fakeRuntime({ replyAfterPolls: 2 });
    const client = await connect(
      backend({
        discoverRuntimes: async () => [{ port: 4321, token: TOKEN, mode: "chat" }],
        fetchImpl: runtime.fetchImpl
      })
    );
    const result = await client.callTool({
      name: "mokun_send_message",
      arguments: { text: "what changed?", wait: true, timeoutSeconds: 5 }
    });
    const body = JSON.parse(textOf(result));
    expect(body).toMatchObject({ status: "done", reply: "answer to what changed?", newChat: true });
    expect(runtime.focused()).toBe("focused-chat");
    const create = runtime.calls.find((call) => call.method === "createSession");
    expect(create?.params).toEqual({ background: true });
    const send = runtime.calls.find((call) => call.method === "sendMessage");
    expect(send?.sessionId).toBe(body.sessionId);
    // A model reads the reply: the app is asked for answers as authored.
    const peek = runtime.calls.find((call) => call.method === "peekSession");
    expect(peek?.params).toEqual({ id: body.sessionId, authored: true });
    // The IPC token authenticates every request but never reaches the caller.
    expect(textOf(result)).not.toContain(TOKEN);
  });

  it("reveal focuses the chat in the app", async () => {
    const runtime = fakeRuntime({ replyAfterPolls: 0 });
    runtime.chats.set("saved-1", {
      activity: {
        status: "idle",
        generating: false,
        phase: "idle",
        pendingPermission: false,
        pendingUserInput: false
      },
      messages: []
    });
    const client = await connect(
      backend({
        discoverRuntimes: async () => [{ port: 4321, token: TOKEN, mode: "chat" }],
        fetchImpl: runtime.fetchImpl
      })
    );
    await client.callTool({
      name: "mokun_send_message",
      arguments: { text: "go", sessionId: "saved-1", reveal: true }
    });
    expect(runtime.focused()).toBe("saved-1");
  });

  it("reports bad arguments as tool errors", async () => {
    const client = await connect(backend({}));
    const result = await client.callTool({ name: "mokun_read_chat", arguments: {} });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe("Invalid arguments: sessionId is required");
    const unknown = await client.callTool({
      name: "mokun_read_chat",
      arguments: { sessionId: "nope" }
    });
    expect(textOf(unknown)).toContain("No Mokun chat with id nope");
  });
});

describe("mokun mcp — what leaves the app", () => {
  it("neither lists nor reads the running incognito chat", async () => {
    const fetchImpl = async (): Promise<Response> =>
      Response.json({
        sessionId: "private-1",
        incognito: true,
        workspaceRoot: "/chat-space",
        sessionActivity: {
          "private-1": {
            status: "running",
            generating: true,
            phase: "working",
            pendingPermission: false,
            pendingUserInput: false
          }
        }
      });
    const server = backend({
      discoverRuntimes: async () => [{ port: 1, token: TOKEN, mode: "chat" }],
      fetchImpl
    });

    const listed = await server.listChats({ limit: 10 });
    expect(listed.chats.map((chat) => chat.id)).toEqual(["saved-1"]);
    await expect(
      server.readChat({ sessionId: "private-1", lastTurns: 5, maxChars: 2000 })
    ).rejects.toThrow(/No Mokun chat/);
  });

  it("aborts the run when the caller cancels its request", async () => {
    let seen: AbortSignal | undefined;
    const client = await connect(
      backend({
        runTask: (input) =>
          new Promise((resolve) => {
            seen = input.signal;
            input.signal?.addEventListener("abort", () =>
              resolve({ outcome: "failed", exitCode: null, result: "", timedOut: false })
            );
          })
      })
    );
    const cancel = new AbortController();
    const call = client.callTool(
      { name: "mokun_run_task", arguments: { prompt: "tidy up", workspace: process.cwd() } },
      { signal: cancel.signal }
    );
    call.catch(() => {});
    await vi.waitFor(() => expect(seen).toBeDefined());
    cancel.abort();
    await vi.waitFor(() => expect(seen?.aborted).toBe(true));
  });
});
