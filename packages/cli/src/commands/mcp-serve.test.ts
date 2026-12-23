import { readFileSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import {
  MokunMcpBackend,
  IpcServer,
  loadSession,
  type ChatCompletionRequest
} from "@mokun/runtime";
import { afterEach, describe, expect, it, vi } from "vitest";

import { buildIpcServerDeps, type BuildIpcServerDepsExtras } from "../gui/build-ipc-server-deps.js";
import { listLiveRuntimeLeases } from "../gui/lease.js";
import { deleteLockfile, writeLockfile } from "../gui/lockfile.js";
import {
  createSessionHostFixture,
  GatedGateway,
  type SessionHostFixture,
  userText
} from "../gui/test-support/session-host-fixture.js";
import { bundleExecEnv, createExecTaskRunner, execArgs, parseExecResult } from "./mcp-run-task.js";

const fixtures: SessionHostFixture[] = [];
const servers: IpcServer[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.stop();
  for (const fixture of fixtures.splice(0)) fixture.ctx.sessionHost.shutdown();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("runtime discovery for `mokun mcp` (the lease is the discovery file)", () => {
  it("finds a live runtime's port + token from its 0600 lease and loses it on shutdown", () => {
    const home = makeTempDirSync("mokun-mcp-lease-");
    vi.spyOn(os, "homedir").mockReturnValue(home);
    writeLockfile("ws1", 4567, "chat", { authToken: "tok" });
    const runDir = path.join(home, ".mokun", "run");
    const file = path.join(runDir, "ws1-chat.json");
    expect(statSync(file).mode & 0o777).toBe(0o600);
    // The lease belongs to another (live) process — this test process is the reader.
    const lease = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    writeFileSync(file, JSON.stringify({ ...lease, pid: process.ppid, pidStartTime: undefined }));

    expect(listLiveRuntimeLeases()).toEqual([
      { port: 4567, token: "tok", mode: "chat", workspaceHash: "ws1" }
    ]);
    // Only the runtime that owns the lease drops it.
    writeFileSync(file, JSON.stringify(lease));
    deleteLockfile("ws1", "chat");
    expect(listLiveRuntimeLeases()).toEqual([]);
  });

  it("skips stale, dead, companion and token-less leases", () => {
    const dir = makeTempDirSync("mokun-mcp-leases-");
    const now = 1_000_000;
    const lease = (name: string, data: Record<string, unknown>) =>
      writeFileSync(
        path.join(dir, name),
        JSON.stringify({
          port: 1,
          pid: 42,
          startedAt: now,
          heartbeatAt: now,
          authToken: "t",
          ...data
        })
      );
    lease("live-code.json", { mode: "code", port: 4001 });
    lease("stale-code.json", { heartbeatAt: now - 60_000 });
    lease("dead-chat.json", { pid: 43 });
    lease("x-companion.json", { mode: "companion" });
    lease("no-token-chat.json", { authToken: undefined });
    writeFileSync(path.join(dir, "half.json"), "{");
    const leases = listLiveRuntimeLeases({ dir, now, isAlive: (pid) => pid === 42 });
    expect(leases).toEqual([{ port: 4001, token: "t", mode: "code" }]);
  });
});

describe("mokun_run_task — `mokun exec` in a child process", () => {
  it("passes the prompt as a value and asks for the JSON result", () => {
    expect(
      execArgs("/b/bin.js", {
        prompt: "--not-a-flag",
        workspace: "/w",
        permissionMode: "ask",
        timeoutMs: 1
      })
    ).toEqual([
      "/b/bin.js",
      "exec",
      "--workspace",
      "/w",
      "--output-format",
      "json",
      "--permission-mode",
      "ask",
      "--prompt",
      "--not-a-flag"
    ]);
  });

  it("derives the app's runtime env only from a bundle layout", () => {
    const entry = "/Applications/Mokun.app/Contents/Resources/Resources/runtime/cli-dist/bin.js";
    expect(bundleExecEnv(entry, {})).toMatchObject({
      MOKUN_RESOURCES: "/Applications/Mokun.app/Contents/Resources/Resources",
      MOKUN_BUNDLE_ROOT: "/Applications/Mokun.app/Contents/Resources/Resources/runtime",
      MOKUN_FORCE_FILE_BACKED_SHELL: "1"
    });
    expect(bundleExecEnv("/repo/packages/cli/dist/bin.js", {})).toEqual({});
    expect(bundleExecEnv(entry, { MOKUN_RESOURCES: "/mine" }).MOKUN_RESOURCES).toBe("/mine");
  });

  it("reads the result line among log noise", () => {
    expect(
      parseExecResult('noise\n{"type":"result","outcome":"completed","result":"ok"}\n')
    ).toEqual({
      type: "result",
      outcome: "completed",
      result: "ok"
    });
    expect(parseExecResult("no protocol")).toBeNull();
  });

  it("runs the child, returns its outcome, and stops it at the deadline", async () => {
    const dir = makeTempDirSync("mokun-mcp-exec-");
    const ok = path.join(dir, "ok.mjs");
    writeFileSync(
      ok,
      `process.stdout.write(JSON.stringify({type:"result",outcome:"blocked",session_id:"s1",result:"half done",permission_denials:["shell: npm i"]})+"\\n");`
    );
    const slow = path.join(dir, "slow.mjs");
    writeFileSync(slow, "setInterval(() => {}, 1000);");
    const input = {
      prompt: "p",
      workspace: dir,
      permissionMode: "ask" as const,
      timeoutMs: 20_000
    };

    await expect(createExecTaskRunner(ok)(input)).resolves.toEqual({
      outcome: "blocked",
      exitCode: 0,
      sessionId: "s1",
      result: "half done",
      timedOut: false,
      permissionDenials: ["shell: npm i"]
    });
    const stopped = await createExecTaskRunner(slow)({ ...input, timeoutMs: 300 });
    expect(stopped).toMatchObject({ outcome: "timed_out", timedOut: true });
  });
});

/** Reply naming the greek marker of the newest user question. */
const echo = (request: ChatCompletionRequest) => {
  const markers = userText(request).match(/alpha|beta|gamma/g) ?? ["?"];
  return { content: `reply to ${markers[markers.length - 1]}` };
};

async function until(condition: () => boolean): Promise<void> {
  for (let i = 0; i < 3_000 && !condition(); i++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  expect(condition()).toBe(true);
}

// Real IPC server + session host: the path the running app serves `mokun mcp` on.
describe("mokun mcp against a running runtime", { timeout: 90_000 }, () => {
  it("sends to a saved background chat and to a new chat without moving the window", async () => {
    const fixture = createSessionHostFixture(new GatedGateway(echo));
    fixtures.push(fixture);
    const { ctx } = fixture;
    const focused = ctx.sessionId;

    // A finished chat that is no longer live: saved to disk, released by the host.
    const { sessionId: saved } = ctx.doCreateSession();
    await ctx.agentController.sendComposer("alpha question");
    ctx.doSwitchSession(focused);
    await until(() => ctx.sessionHost.get(saved) === undefined);
    expect(loadSession(saved)?.messages.map((m) => m.text)).toContain("reply to alpha");

    const extras = {
      settingsUpdater: {
        syncInMemorySettingsFromGlobalProvider: () => {},
        applySettingsUpdate: async () => {}
      }
    } as unknown as BuildIpcServerDepsExtras;
    const server = new IpcServer(buildIpcServerDeps(ctx, extras));
    servers.push(server);
    const port = await server.start();
    const backend = new MokunMcpBackend({
      discoverRuntimes: async () => [
        { port, token: server.getAuthToken(), mode: "code", workspaceHash: "fixture" }
      ],
      hashWorkspace: () => "fixture",
      runTask: async () => {
        throw new Error("not used");
      },
      searchMemory: async () => [],
      pollIntervalMs: 50
    });

    const followUp = await backend.sendMessage({
      text: "beta follow-up",
      sessionId: saved,
      reveal: false,
      wait: true,
      timeoutMs: 60_000
    });
    expect(followUp).toMatchObject({ sessionId: saved, status: "done", reply: "reply to beta" });
    expect(ctx.sessionId).toBe(focused);
    // Finished in the background: saved and released again.
    await until(() => ctx.sessionHost.get(saved) === undefined);
    expect(loadSession(saved)?.messages.map((m) => m.text)).toContain("reply to beta");

    const fresh = await backend.sendMessage({
      text: "gamma in a new chat",
      reveal: false,
      wait: true,
      timeoutMs: 60_000
    });
    expect(fresh).toMatchObject({ newChat: true, status: "done", reply: "reply to gamma" });
    expect(ctx.sessionId).toBe(focused);

    const read = await backend.readChat({ sessionId: saved, lastTurns: 10, maxChars: 10_000 });
    expect(read.transcript).toContain("## User\nbeta follow-up");
    const list = await backend.listChats({ limit: 10 });
    expect(list.appRunning).toBe(true);
    expect(list.chats.map((chat) => chat.id)).toEqual(
      expect.arrayContaining([saved, (fresh as { sessionId: string }).sessionId])
    );
  });
});
