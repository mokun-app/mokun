import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  chmodSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  utimesSync,
  writeFileSync
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { getCompanionTokenPath, getGlobalConfigDir, getSecretBlobDir } from "@mokun/core";
import { resolveSandboxSecretDenyPaths } from "@mokun/runtime";
import { findPhoneListenerLease, listLiveRuntimeLeases, refreshLease } from "@mokun/runtime";
import { readRuntimeLease, updateLeaseLifetime } from "@mokun/runtime";
import { decideReap, deleteLockfile, writeLockfile } from "@mokun/runtime";
import { killStaleProcesses } from "./lockfile-reaper.js";
import { makeTempDirSync } from "@mokun/core/test-support";

let runDir: string;

// getRunDir() reads os.homedir() at call time, so spying here redirects every
// lockfile operation into an isolated fake HOME — we never touch ~/.mokun/run.
beforeEach(() => {
  const home = makeTempDirSync("mokun-lockfile-");
  vi.spyOn(os, "homedir").mockReturnValue(home);
  runDir = path.join(home, ".mokun", "run");
});

afterEach(() => {
  vi.restoreAllMocks();
});

const DEAD_PID = 2_147_483_600;

function writeRawLockfile(name: string, pid: number): void {
  mkdirSync(runDir, { recursive: true });
  writeFileSync(
    path.join(runDir, name),
    JSON.stringify({ port: 5000, pid, pgid: pid, startedAt: Date.now() })
  );
}

describe("lockfile per-mode tracking", () => {
  it("writes a distinct file per (workspace, mode)", () => {
    writeLockfile("abc123", 4101, "code");
    writeLockfile("abc123", 4102, "chat");
    expect(readdirSync(runDir).sort()).toEqual(["abc123-chat.json", "abc123-code.json"]);
  });

  it("keeps a lease another process wrote over this one's", () => {
    writeLockfile("abc123", 4101, "code");
    writeRawLockfile("abc123-code.json", DEAD_PID);
    deleteLockfile("abc123", "code");
    expect(readdirSync(runDir)).toEqual(["abc123-code.json"]);
  });

  it("deletes only the matching mode's lockfile", () => {
    writeLockfile("abc123", 4101, "code");
    writeLockfile("abc123", 4102, "chat");
    deleteLockfile("abc123", "code");
    expect(readdirSync(runDir)).toEqual(["abc123-chat.json"]);
  });
});

describe("killStaleProcesses", () => {
  it("removes lockfiles for dead pids without throwing", async () => {
    writeRawLockfile("abc123-code.json", DEAD_PID);
    await killStaleProcesses("abc123");
    expect(readdirSync(runDir)).not.toContain("abc123-code.json");
  });

  it("reaps across all modes of a workspace and leaves others alone", async () => {
    writeRawLockfile("abc123-code.json", DEAD_PID);
    writeRawLockfile("abc123-chat.json", DEAD_PID);
    writeRawLockfile("other999-code.json", DEAD_PID);
    await killStaleProcesses("abc123");
    expect(readdirSync(runDir)).toEqual(["other999-code.json"]);
  });

  it("drops logs untouched for weeks unless their runtime still holds a lease", async () => {
    const weeksAgo = new Date(Date.now() - 21 * 24 * 60 * 60_000);
    writeRawLockfile("busy777-code.json", DEAD_PID);
    const logs = [
      "gone111-code.log",
      "gone111-code.log.old",
      "busy777-code.log",
      "new222-chat.log"
    ];
    for (const name of logs) {
      const file = path.join(runDir, name);
      writeFileSync(file, "a line");
      if (name !== "new222-chat.log") utimesSync(file, weeksAgo, weeksAgo);
    }
    await killStaleProcesses("abc123");
    expect(readdirSync(runDir).sort()).toEqual([
      "busy777-code.json",
      "busy777-code.log",
      "new222-chat.log"
    ]);
  });

  it("never sends a kill signal to its own process", async () => {
    const killSpy = vi.spyOn(process, "kill");
    writeRawLockfile("abc123-code.json", process.pid);
    await killStaleProcesses("abc123");
    const sentToSelf = killSpy.mock.calls.some(
      ([target, sig]) => (target === process.pid || target === -process.pid) && sig !== 0
    );
    expect(sentToSelf).toBe(false);
  });
});

describe("killStaleProcesses health probe", () => {
  function writeLiveLease(name: string, mode: string): void {
    mkdirSync(runDir, { recursive: true });
    writeFileSync(
      path.join(runDir, name),
      JSON.stringify({
        port: 5000,
        pid: process.ppid,
        pgid: process.ppid,
        startedAt: Date.now(),
        heartbeatAt: Date.now(),
        authToken: "token-for-test",
        mode
      })
    );
  }

  it("probes a live chat runtime's /health but never the companion's TLS listener", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => new Response("{}", { status: 503 }));
    writeLiveLease("abc123-companion.json", "companion");
    await killStaleProcesses("abc123");
    expect(fetchSpy).not.toHaveBeenCalled();
    writeLiveLease("abc123-chat.json", "chat");
    await killStaleProcesses("abc123");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});

describe("lease heartbeat", () => {
  it("rewrites the lease atomically, owner-only, keeping its token", () => {
    writeLockfile("abc123", 4101, "code", { authToken: "secret" });
    const lease = path.join(runDir, "abc123-code.json");
    // A world-readable lease is tightened by the refresh, not left as found.
    chmodSync(lease, 0o644);
    const before = JSON.parse(readFileSync(lease, "utf-8")) as { heartbeatAt: number };
    vi.spyOn(Date, "now").mockReturnValue(before.heartbeatAt + 15_000);
    refreshLease("abc123", "code");
    const after = JSON.parse(readFileSync(lease, "utf-8")) as {
      heartbeatAt: number;
      authToken: string;
    };
    expect(after.heartbeatAt).toBe(before.heartbeatAt + 15_000);
    expect(after.authToken).toBe("secret");
    expect(statSync(lease).mode & 0o777).toBe(0o600);
    // No temp sibling is left behind for a reaper to trip over.
    expect(readdirSync(runDir)).toEqual(["abc123-code.json"]);
  });
});

describe("killStaleProcesses with a lease that is still being written", () => {
  it("keeps a lease that parses on the second read", async () => {
    mkdirSync(runDir, { recursive: true });
    const file = path.join(runDir, "abc123-code.json");
    writeFileSync(file, "");
    // The writer finishes while the reaper waits out its first failed read.
    const wait = vi.spyOn(Atomics, "wait").mockImplementation(() => {
      writeFileSync(
        file,
        JSON.stringify({ port: 5000, pid: process.pid, pgid: process.pid, startedAt: 1 })
      );
      return "ok";
    });
    await killStaleProcesses("abc123");
    expect(wait).toHaveBeenCalledTimes(1);
    // Its own lease is skipped-self → removed; the point is that it was parsed, not "corrupt".
    expect(readdirSync(runDir)).toEqual([]);
  });

  it("drops a lease that stays unreadable", async () => {
    mkdirSync(runDir, { recursive: true });
    writeFileSync(path.join(runDir, "abc123-code.json"), "{not json");
    await killStaleProcesses("abc123");
    expect(readdirSync(runDir)).toEqual([]);
  });
});

describe("decideReap (lease policy)", () => {
  const now = 1_000_000;
  const alive = () => true;
  const dead = () => false;
  const noStart = () => undefined;

  it("yields to a live incumbent with a fresh heartbeat instead of killing it", () => {
    // This is the exact case that used to kill a running session on a second boot.
    const decision = decideReap(
      { pid: 999, heartbeatAt: now - 5_000, pidStartTime: "start-A" },
      { now, selfPid: 1, isAlive: alive, readStart: () => "start-A" }
    );
    expect(decision).toBe("yield-live");
  });

  it("reaps an alive process whose heartbeat has gone stale (orphan)", () => {
    const decision = decideReap(
      { pid: 999, heartbeatAt: now - 120_000, pidStartTime: "start-A" },
      { now, selfPid: 1, isAlive: alive, readStart: () => "start-A" }
    );
    expect(decision).toBe("reap");
  });

  it("never signals a recycled PID (start time changed)", () => {
    const decision = decideReap(
      { pid: 999, heartbeatAt: now - 120_000, pidStartTime: "start-A" },
      { now, selfPid: 1, isAlive: alive, readStart: () => "start-B" }
    );
    expect(decision).toBe("pid-reused");
  });

  it("drops without reaping when a stale lease has no recorded start time", () => {
    expect(
      decideReap(
        { pid: 999, heartbeatAt: now - 120_000 },
        { now, selfPid: 1, isAlive: alive, readStart: () => "start-A" }
      )
    ).toBe("identity-unproven");
  });

  it("drops without reaping when the current start time cannot be read", () => {
    expect(
      decideReap(
        { pid: 999, heartbeatAt: now - 120_000, pidStartTime: "start-A" },
        { now, selfPid: 1, isAlive: alive, readStart: noStart }
      )
    ).toBe("identity-unproven");
  });

  it("still yields to a fresh heartbeat when identity is unknown", () => {
    expect(
      decideReap(
        { pid: 999, heartbeatAt: now - 5_000 },
        { now, selfPid: 1, isAlive: alive, readStart: noStart }
      )
    ).toBe("yield-live");
  });

  it("removes a stale lease whose process is gone", () => {
    expect(
      decideReap(
        { pid: 999, heartbeatAt: now },
        { now, selfPid: 1, isAlive: dead, readStart: noStart }
      )
    ).toBe("remove-stale");
  });

  it("skips its own lease", () => {
    expect(decideReap({ pid: 42 }, { now, selfPid: 42, isAlive: alive, readStart: noStart })).toBe(
      "skip-self"
    );
  });
});

describe("killStaleProcesses signalling", () => {
  const staleAt = Date.now() - 120_000;

  function writeLease(fields: Record<string, unknown>): string {
    mkdirSync(runDir, { recursive: true });
    const file = path.join(runDir, "abc123-code.json");
    writeFileSync(
      file,
      JSON.stringify({
        port: 4101,
        pgid: 4242,
        startedAt: staleAt,
        heartbeatAt: staleAt,
        ...fields
      })
    );
    return file;
  }

  function spyKill(aliveOnProbe: boolean) {
    return vi.spyOn(process, "kill").mockImplementation(((
      pid: number,
      signal?: string | number
    ) => {
      if (signal === 0) {
        if (aliveOnProbe) return true;
        throw Object.assign(new Error("ESRCH"), { code: "ESRCH" });
      }
      return true;
    }) as typeof process.kill);
  }

  const signals = (kill: ReturnType<typeof spyKill>) =>
    kill.mock.calls.filter(([, signal]) => signal !== 0);

  it("signals nothing and drops the lease when the pid is alive but its identity is unproven", async () => {
    const file = writeLease({ pid: 4242 });
    const kill = spyKill(true);
    await killStaleProcesses("abc123");
    expect(signals(kill)).toEqual([]);
    expect(readdirSync(runDir)).not.toContain(path.basename(file));
  });

  it("signals nothing for a dead pid and cleans up its lease", async () => {
    writeLease({ pid: 4242, pidStartTime: "start-A" });
    const kill = spyKill(false);
    await killStaleProcesses("abc123");
    expect(signals(kill)).toEqual([]);
    expect(readdirSync(runDir)).toEqual([]);
  });
});

describe("probeIncumbentHealth", () => {
  it("marks protocol mismatch as incompatible without throwing", async () => {
    const { probeIncumbentHealth } = await import("./lockfile-reaper.js");
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ ok: true, buildHash: "abc", protocolVersion: 99 }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      })) as unknown as typeof fetch;
    const probe = await probeIncumbentHealth({
      port: 9,
      authToken: "tok",
      expectedProtocol: 1,
      fetchImpl
    });
    expect(probe.compatible).toBe(false);
    expect(probe.reason).toMatch(/protocol mismatch/i);
  });

  it("accepts matching protocol", async () => {
    const { probeIncumbentHealth } = await import("./lockfile-reaper.js");
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ ok: true, buildHash: "abc", protocolVersion: 1 }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      })) as unknown as typeof fetch;
    const probe = await probeIncumbentHealth({
      port: 9,
      authToken: "tok",
      expectedProtocol: 1,
      fetchImpl
    });
    expect(probe.compatible).toBe(true);
    expect(probe.ok).toBe(true);
  });
});

describe("IPC secrets stay behind the shell-sandbox deny", () => {
  function isCovered(file: string, deny: { directories: string[]; files: string[] }): boolean {
    return (
      deny.files.includes(file) ||
      deny.directories.some((dir) => file === dir || file.startsWith(`${dir}${path.sep}`))
    );
  }

  it("writes leases (with authToken) owner-only into a denied directory", () => {
    writeLockfile("abc123", 4101, "code", { authToken: "secret" });
    const home = os.homedir();
    const lease = path.join(runDir, "abc123-code.json");
    expect(isCovered(lease, resolveSandboxSecretDenyPaths({ homeDir: home }))).toBe(true);
    expect(statSync(runDir).mode & 0o777).toBe(0o700);
    expect(statSync(lease).mode & 0o777).toBe(0o600);
  });

  it("tightens a pre-existing world-readable run dir", () => {
    mkdirSync(runDir, { recursive: true, mode: 0o755 });
    writeLockfile("abc123", 4101, "code", { authToken: "secret" });
    expect(statSync(runDir).mode & 0o777).toBe(0o700);
  });

  it("keeps the companion's device state and the retired shared token behind the deny list", () => {
    const home = os.homedir();
    const configDir = getGlobalConfigDir({
      platform: process.platform,
      homeDir: home,
      ...(process.env.APPDATA ? { appData: process.env.APPDATA } : {})
    });
    const deny = resolveSandboxSecretDenyPaths({ homeDir: home });
    const devices = path.join(getSecretBlobDir(configDir), "companion", "devices.json");
    expect(isCovered(devices, deny)).toBe(true);
    expect(isCovered(getCompanionTokenPath(configDir), deny)).toBe(true);
  });
});

describe("code runtime phone listener lease", () => {
  const listener = { port: 5555, token: "listener-token" };

  function leaseOf(mode: string): Record<string, unknown> {
    return JSON.parse(readFileSync(path.join(runDir, `abc123-${mode}.json`), "utf-8"));
  }

  /** A lease as another live process wrote it (this process's own lease is skipped). */
  function writeForeignLease(mode: string, extra: Record<string, unknown>): void {
    mkdirSync(runDir, { recursive: true });
    writeFileSync(
      path.join(runDir, `abc123-${mode}.json`),
      JSON.stringify({
        port: 4101,
        pid: 4242,
        pgid: 4242,
        mode,
        startedAt: Date.now(),
        heartbeatAt: Date.now(),
        workspaceHash: "abc123",
        authToken: "ipc-token",
        ...extra
      })
    );
  }

  it("publishes the listener in a chat or code lease only, owner-readable", () => {
    writeLockfile("abc123", 4101, "code", { authToken: "t", companionListener: listener });
    writeLockfile("abc123", 4102, "companion", { authToken: "t", companionListener: listener });
    writeLockfile("abc123", 4103, "chat", { authToken: "t", companionListener: listener });
    expect(leaseOf("code")).toMatchObject({
      companionPort: 5555,
      companionToken: "listener-token"
    });
    expect(leaseOf("companion")).not.toHaveProperty("companionPort");
    expect(leaseOf("companion")).not.toHaveProperty("companionToken");
    expect(leaseOf("chat")).toMatchObject({ companionPort: 5555 });
    expect(statSync(path.join(runDir, "abc123-code.json")).mode & 0o777).toBe(0o600);
  });

  it("keeps the listener through a heartbeat refresh", () => {
    writeLockfile("abc123", 4101, "code", { companionListener: listener });
    refreshLease("abc123", "code");
    expect(leaseOf("code")).toMatchObject({ companionPort: 5555 });
  });

  it("finds the live lease of a project in the asked mode and nothing else", () => {
    writeForeignLease("code", { companionPort: 5555, companionToken: "listener-token" });
    writeForeignLease("chat", { companionPort: 6666, companionToken: "chat-token" });
    const isAlive = () => true;
    expect(findPhoneListenerLease("abc123", "code", { isAlive })).toEqual({
      port: 5555,
      token: "listener-token",
      projectId: "abc123"
    });
    expect(findPhoneListenerLease("abc123", "chat", { isAlive })).toEqual({
      port: 6666,
      token: "chat-token",
      projectId: "abc123"
    });
    expect(findPhoneListenerLease("other", "code", { isAlive })).toBeNull();
    expect(findPhoneListenerLease("abc123", "code", { isAlive: () => false })).toBeNull();
    expect(
      findPhoneListenerLease("abc123", "code", { isAlive, now: Date.now() + 10 * 60_000 })
    ).toBeNull();
  });

  it("finds nothing for a lease without a listener or in another mode", () => {
    writeForeignLease("code", {});
    expect(findPhoneListenerLease("abc123", "code", { isAlive: () => true })).toBeNull();
    writeForeignLease("code", { mode: "chat", companionPort: 5555, companionToken: "x" });
    expect(findPhoneListenerLease("abc123", "code", { isAlive: () => true })).toBeNull();
  });

  it("never lists the listener to local runtime clients", () => {
    writeForeignLease("code", { companionPort: 5555, companionToken: "listener-token" });
    const leases = listLiveRuntimeLeases({ isAlive: () => true });
    expect(leases).toHaveLength(1);
    expect(JSON.stringify(leases)).not.toContain("listener-token");
  });
});

describe("a lease that looks stale after sleep", () => {
  const staleAt = Date.now() - 120_000;

  it("leaves a runtime that still answers alone: no signal, lease kept", async () => {
    writeLockfile("abc123", 4101, "code", { authToken: "secret" });
    const file = path.join(runDir, "abc123-code.json");
    const lease = JSON.parse(readFileSync(file, "utf-8")) as Record<string, unknown>;
    const other = { ...lease, pid: process.ppid, pgid: process.ppid, heartbeatAt: staleAt };
    delete (other as { pidStartTime?: string }).pidStartTime;
    writeFileSync(file, JSON.stringify(other));
    vi.spyOn(globalThis, "fetch").mockImplementation(
      async () => new Response(JSON.stringify({ ok: true, protocolVersion: 1 }))
    );
    const kill = vi.spyOn(process, "kill");

    await killStaleProcesses("abc123");

    expect(readdirSync(runDir)).toEqual(["abc123-code.json"]);
    expect(kill.mock.calls.filter(([, signal]) => signal !== 0)).toEqual([]);
  });
});

describe("what a lease says about its runtime", () => {
  const facts = {
    instanceId: "instance-1",
    lifetime: "owned" as const,
    protocolVersion: 1,
    sandboxFloor: "require",
    features: ["views", "release"],
    parentPid: 4242
  };

  it("carries identity, lifetime, protocol, floor and features to discovery", () => {
    writeLockfile("abc123", 4101, "code", { authToken: "t", buildHash: "b-1", ...facts });
    const [row] = listLiveRuntimeLeases({ now: Date.now() });
    // This process's own lease is not listed; read it as another caller would.
    expect(row).toBeUndefined();
    expect(readRuntimeLease("abc123", "code")).toMatchObject({ ...facts, buildHash: "b-1" });
  });

  it("hands a client the facts but not the process ids", () => {
    writeLockfile("abc123", 4101, "code", { authToken: "t", buildHash: "b-1", ...facts });
    const file = path.join(runDir, "abc123-code.json");
    const lease = JSON.parse(readFileSync(file, "utf-8")) as Record<string, unknown>;
    delete lease.pidStartTime;
    writeFileSync(file, JSON.stringify({ ...lease, pid: process.ppid }));

    const [row] = listLiveRuntimeLeases();

    const { parentPid: _starter, ...shared } = facts;
    expect(row).toEqual({
      port: 4101,
      token: "t",
      mode: "code",
      workspaceHash: "abc123",
      buildHash: "b-1",
      ...shared
    });
  });

  it("changes the lifetime of its own lease only", () => {
    writeLockfile("abc123", 4101, "code", { authToken: "t", ...facts });
    updateLeaseLifetime("abc123", "code", "clients");
    expect(readRuntimeLease("abc123", "code")?.lifetime).toBe("clients");
    expect(readRuntimeLease("abc123", "chat")).toBeNull();
  });
});
