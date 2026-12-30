import { existsSync } from "node:fs";
import path from "node:path";
import { IpcServer, loadSession, type ChatCompletionRequest } from "@mokun/runtime";
import { afterEach, expect, it, vi } from "vitest";

import { buildIpcServerDeps, type BuildIpcServerDepsExtras } from "./build-ipc-server-deps.js";
import {
  createSessionHostFixture,
  GatedGateway,
  type ScriptedReply,
  type SessionHostFixture
} from "./test-support/session-host-fixture.js";

let fixture: SessionHostFixture | undefined;
let server: IpcServer | undefined;
afterEach(() => {
  server?.stop();
  fixture?.ctx.sessionHost.shutdown();
  vi.unstubAllEnvs();
});

function writeThenAnswer(request: ChatCompletionRequest): ScriptedReply {
  return request.messages.some((m) => m.role === "tool")
    ? { content: "done" }
    : { toolCall: { name: "workspace_create", args: { path: "note.txt", content: "hello" } } };
}

it("a restored chat stays listed and undoable while another chat is on screen", async () => {
  fixture = createSessionHostFixture(new GatedGateway(writeThenAnswer));
  const { ctx, root } = fixture;
  const deps = buildIpcServerDeps(ctx, {} as BuildIpcServerDepsExtras);
  server = new IpcServer(deps);
  const port = await server.start();
  const call = async (method: string, params: unknown, sessionId: string) => {
    const response = await fetch(`http://127.0.0.1:${port}/api/action`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Mokun-Token": server!.getAuthToken() },
      body: JSON.stringify({ id: "r", method, params, sessionId })
    });
    return ((await response.json()) as { result?: { success?: boolean } }).result;
  };
  const listed = () => deps.listSessions!().map((row) => row.id);

  const restored = ctx.sessionId;
  await ctx.agentController.sendComposer("write a note");
  await vi.waitFor(() => expect(loadSession(restored)).not.toBeNull(), { timeout: 10_000 });
  const runId = ctx.store.getState().messages.find((m) => m.role === "user")?.checkpointRunId;
  expect((await call("rewindTo", { runId }, restored))?.success).toBe(true);
  expect(existsSync(path.join(root, "note.txt"))).toBe(false);

  ctx.doCreateSession();
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(ctx.sessionId).not.toBe(restored);
  expect(listed()).toContain(restored);

  expect((await call("undoRewind", {}, restored))?.success).toBe(true);
  expect(existsSync(path.join(root, "note.txt"))).toBe(true);
  // Nothing left to take back: the chat leaves memory like any idle one.
  await vi.waitFor(() => expect(ctx.sessionHost.get(restored)).toBeUndefined());
  expect(listed()).toContain(restored);
}, 60_000);
