import type { ChildProcess } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hashWorkspace, writeLockfile } from "@mokun/runtime";
import { makeTempDirSync } from "@mokun/core/test-support";

import { claimBootFolder } from "./boot-claim.js";
import { claimRuntimeSlot } from "./runtime-claim.js";
import { firstLine, spawnFakeRuntime } from "./test-support/spawn-fake-runtime.js";

const HASH = "abc123";
let home: string;
let children: ChildProcess[] = [];
let servers: Server[] = [];

beforeEach(() => {
  home = makeTempDirSync("mokun-claim-");
  vi.spyOn(os, "homedir").mockReturnValue(home);
});

afterEach(() => {
  for (const child of children) child.kill("SIGKILL");
  for (const server of servers) server.close();
  children = [];
  servers = [];
  vi.restoreAllMocks();
});

async function healthServer(): Promise<number> {
  const server = createServer((_req, res) => {
    res.end(JSON.stringify({ ok: true, protocolVersion: 1 }));
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return (server.address() as { port: number }).port;
}

/** A lease of a live process that is not this one (the test runner's parent). */
function incumbent(port: number, fields: Record<string, unknown>, hash = HASH): void {
  writeLockfile(hash, port, "code", { authToken: "t", instanceId: "instance-1" });
  const file = path.join(home, ".mokun", "run", `${hash}-code.json`);
  const lease = JSON.parse(readFileSync(file, "utf-8")) as Record<string, unknown>;
  delete lease.pidStartTime;
  writeFileSync(file, JSON.stringify({ ...lease, pid: process.ppid, ...fields }));
}

const claim = (starterPid = 11) =>
  claimRuntimeSlot({ workspaceHash: HASH, mode: "code", starterPid, handoverWaitMs: 600 });

describe("claimRuntimeSlot", () => {
  it("wins a folder nobody serves", async () => {
    const outcome = await claim();
    expect(outcome.won).toBe(true);
    if (outcome.won) outcome.release();
  });

  it("refuses a shared runtime and names it, without its token", async () => {
    const port = await healthServer();
    incumbent(port, { lifetime: "clients" });
    expect(await claim()).toEqual({
      won: false,
      code: "runtime_already_running",
      incumbent: expect.objectContaining({ port, pid: process.ppid, instanceId: "instance-1" })
    });
    expect(JSON.stringify(await claim())).not.toContain('"t"');
  });

  it("refuses a healthy runtime whose heartbeat looks stale and never signals it", async () => {
    incumbent(await healthServer(), { lifetime: "clients", heartbeatAt: Date.now() - 600_000 });
    const kill = vi.spyOn(process, "kill");
    expect((await claim()).won).toBe(false);
    expect(kill.mock.calls.filter(([, signal]) => signal !== 0)).toEqual([]);
  });

  it("waits for the runtime the same starter is stopping, then wins", async () => {
    const port = await healthServer();
    incumbent(port, { lifetime: "owned", parentPid: 11 });
    setTimeout(() => {
      servers[0]!.close();
      writeFileSync(path.join(home, ".mokun", "run", `${HASH}-code.json`), "{}");
    }, 200);
    const outcome = await claim(11);
    expect(outcome.won).toBe(true);
    if (outcome.won) outcome.release();
  });

  it("refuses at once when another live starter owns the runtime", async () => {
    incumbent(await healthServer(), { lifetime: "owned", parentPid: process.pid });
    expect((await claim(11)).won).toBe(false);
  });

  it("lets exactly one of two parallel boots win", async () => {
    children = [1, 2].map(() => spawnFakeRuntime(home, [HASH, "code", "11"]));
    const lines = await Promise.all(children.map(firstLine));
    expect(lines.filter((line) => line.ready)).toHaveLength(1);
    expect(lines.filter((line) => line.refused)).toEqual([{ refused: "runtime_already_running" }]);
  }, 30_000);
});

describe("a refused start", () => {
  it.each([
    ["clients", "a shared Mokun runtime already has this folder open"],
    ["owned", "another Mokun app already has this folder open"]
  ])("tells the person one sentence they can act on (%s)", async (lifetime, fact) => {
    const workspace = makeTempDirSync("mokun-claim-project-");
    const hash = hashWorkspace(workspace);
    incumbent(await healthServer(), { lifetime, parentPid: process.pid }, hash);
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    const line = vi.spyOn(process.stdout, "write").mockReturnValue(true);
    expect(await claimBootFolder(workspace)).toBeNull();
    expect(said).toHaveBeenCalledTimes(1);
    const sentence = String(said.mock.calls[0]![0]);
    expect(sentence).toContain(fact);
    expect(sentence.match(/\. |\n/g)).toBeNull();
    expect(sentence).not.toContain(home);
    expect(JSON.parse(String(line.mock.calls[0]![0]))).toMatchObject({
      refused: { code: "runtime_already_running", incumbent: { instanceId: "instance-1" } }
    });
  });
});
