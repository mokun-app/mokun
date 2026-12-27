import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { existsSync, readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { acquireRuntimeLease, beginBootLog, cleanupOnParentDeathOrSignal } from "./boot-log.js";

function fakeStdin() {
  const stream = new EventEmitter() as EventEmitter & { resume: () => void };
  stream.resume = vi.fn();
  return stream;
}

describe("cleanupOnParentDeathOrSignal stdin stop", () => {
  it("cleans up on stdin end when MOKUN_STOP_ON_STDIN_EOF=1", () => {
    const cleanup = vi.fn(async () => {});
    const stdin = fakeStdin();
    const dispose = cleanupOnParentDeathOrSignal(cleanup, undefined, {
      stdin,
      env: { MOKUN_STOP_ON_STDIN_EOF: "1" }
    });
    expect(stdin.resume).toHaveBeenCalled();
    stdin.emit("end");
    expect(cleanup).toHaveBeenCalledWith(0);
    dispose();
  });

  it("ignores stdin when the env var is absent", () => {
    const cleanup = vi.fn(async () => {});
    const stdin = fakeStdin();
    const dispose = cleanupOnParentDeathOrSignal(cleanup, undefined, { stdin, env: {} });
    stdin.emit("end");
    stdin.emit("close");
    expect(stdin.resume).not.toHaveBeenCalled();
    expect(cleanup).not.toHaveBeenCalled();
    dispose();
  });
});

describe("cleanupOnParentDeathOrSignal with other clients", () => {
  it("keeps running when the starter's stdin closes and the runtime is kept", () => {
    const cleanup = vi.fn(async () => {});
    const stdin = fakeStdin();
    let keep = true;
    const dispose = cleanupOnParentDeathOrSignal(cleanup, undefined, {
      stdin,
      env: { MOKUN_STOP_ON_STDIN_EOF: "1" },
      keepsRunning: () => keep
    });
    stdin.emit("end");
    expect(cleanup).not.toHaveBeenCalled();
    keep = false;
    stdin.emit("close");
    expect(cleanup).toHaveBeenCalledWith(0);
    dispose();
  });
});

describe("beginBootLog", () => {
  it("keeps stdout for the ready line: a log during boot goes to stderr", () => {
    const saved = { log: console.log, info: console.info, debug: console.debug };
    const stdout = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const stderr = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      beginBootLog("companion", true);
      console.log("Yielding to live runtime pid=1 (lease.json); not reaping");
      expect(stdout).not.toHaveBeenCalled();
      expect(stderr).toHaveBeenCalledWith(
        "Yielding to live runtime pid=1 (lease.json); not reaping"
      );
    } finally {
      Object.assign(console, saved);
      stdout.mockRestore();
      stderr.mockRestore();
    }
  });
});

describe("leases of hosts outside the folder claim", () => {
  it("writes none for an inert test host and its own file for the phone gateway", () => {
    const home = makeTempDirSync("mokun-inert-lease-");
    vi.spyOn(os, "homedir").mockReturnValue(home);
    const run = path.join(home, ".mokun", "run");
    vi.stubEnv("MOKUN_INERT", "1");
    acquireRuntimeLease("abc123", "code", 4100, {})();
    expect(existsSync(run) ? readdirSync(run) : []).toEqual([]);
    vi.unstubAllEnvs();
    acquireRuntimeLease("abc123", "companion", 4200, {})();
    expect(readdirSync(run)).toEqual(["abc123-companion.json"]);
    vi.restoreAllMocks();
  });
});
