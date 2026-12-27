import type { ChildProcess } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { writeLockfile } from "@mokun/runtime";
import { makeTempDirSync } from "@mokun/core/test-support";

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
function incumbent(port: number, fields: Record<string, unknown>): void {
  writeLockfile(HASH, port, "code", { authToken: "t", instanceId: "instance-1" });
  const file = path.join(home, ".mokun", "run", `${HASH}-code.json`);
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
