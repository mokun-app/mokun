import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { opClass, resolveDeadline } from "../utils/learned-deadline.js";
import {
  execFileInProcessGroup,
  killLiveProcessGroups,
  windowsTaskkillArgs
} from "./process-group.js";

/** Running (not a zombie awaiting its reaper, not gone). */
function processAlive(pid: number): boolean {
  try {
    const stat = execFileSync("/bin/ps", ["-o", "stat=", "-p", String(pid)], {
      encoding: "utf8"
    }).trim();
    return stat !== "" && !stat.startsWith("Z");
  } catch {
    return false; // ps exits 1 when the pid is gone
  }
}

/**
 * A helper that ignores SIGTERM (inherited across exec, so its grandchild does
 * too), forks a grandchild, records both pids and hangs.
 */
async function stubbornHelper(dir: string): Promise<{ script: string; pids: string }> {
  const pids = path.join(dir, "pids");
  const script = path.join(dir, "stubborn");
  await writeFile(
    script,
    `#!/bin/sh
trap '' TERM
sleep 1000 &
echo "$$ $!" >> "${pids}"
wait
`
  );
  await chmod(script, 0o755);
  return { script, pids };
}

async function recordedPids(file: string): Promise<number[]> {
  await vi.waitFor(() => expect(existsSync(file)).toBe(true), { timeout: 10_000 });
  return (await readFile(file, "utf8")).split(/\s+/).filter(Boolean).map(Number);
}

describe.skipIf(process.platform === "win32")("execFileInProcessGroup", () => {
  it("returns output and rejects a failing exit with its stderr", async () => {
    await expect(
      execFileInProcessGroup("/bin/sh", ["-c", "printf ok"], { timeout: 10_000 })
    ).resolves.toEqual({ stdout: "ok", stderr: "" });
    await expect(
      execFileInProcessGroup("/bin/sh", ["-c", "echo nope >&2; exit 3"], { timeout: 10_000 })
    ).rejects.toThrow(/exit 3[\s\S]*nope/);
  });

  it("feeds stdin, streams stderr and keeps multibyte text whole across chunks", async () => {
    const seen: string[] = [];
    // 100k × "ä" (2 bytes each) spans many pipe chunks; an odd boundary would split a character.
    const { stdout, stderr } = await execFileInProcessGroup(
      process.execPath,
      [
        "-e",
        `let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{process.stderr.write("progress = 50%");process.stdout.write(s+"ä".repeat(100000))})`
      ],
      { timeout: 10_000, input: "secret:", onStderr: (chunk) => seen.push(chunk) }
    );
    expect(stdout).toBe(`secret:${"ä".repeat(100000)}`);
    expect(stderr).toBe("progress = 50%");
    expect(seen.join("")).toBe("progress = 50%");
  });

  it("leaves no process behind a timeout, even one that ignores SIGTERM", async () => {
    const helper = await stubbornHelper(await makeTempDir("mokun-pgroup-timeout-"));
    // The verdict does not depend on machine speed: the promise settles only
    // after the helper exited, whenever the timeout fired. The 2 s only leave
    // the shell time to record its pids under full-suite load.
    await expect(
      execFileInProcessGroup(helper.script, [], { timeout: 2_000, killGraceMs: 100 })
    ).rejects.toThrow(/timed out/);
    const [child, grandchild] = await recordedPids(helper.pids);
    expect(processAlive(child!)).toBe(false);
    // The grandchild got the same SIGKILL; only its reaping is asynchronous.
    await vi.waitFor(() => expect(processAlive(grandchild!)).toBe(false), { timeout: 5_000 });
  });

  it("cuts at a learned deadline, names the cut, and learns from completed runs only", async () => {
    const learn = { key: opClass("test-pgroup", "sleeper"), priorMs: 300, ceilingMs: 5_000 };
    const bounds = { floorMs: 300, ceilingMs: 5_000, priorMs: 300 };
    await expect(
      execFileInProcessGroup("/bin/sh", ["-c", "sleep 30"], { timeout: learn, killGraceMs: 100 })
    ).rejects.toThrow(/timed out after 300 ms \(cut at 300 ms \(prior\)\)/);
    expect(resolveDeadline(learn.key, bounds)).toMatchObject({ ms: 600, backoff: 1, samples: 1 });
    await execFileInProcessGroup("/bin/sh", ["-c", "printf ok"], { timeout: learn });
    expect(resolveDeadline(learn.key, bounds)).toMatchObject({ ms: 300, backoff: 0, samples: 2 });
    await expect(
      execFileInProcessGroup("/nonexistent/mokun-test-binary", [], { timeout: learn })
    ).rejects.toThrow();
    expect(resolveDeadline(learn.key, bounds).samples).toBe(2);
  });

  it("stops the whole group on abort", async () => {
    const helper = await stubbornHelper(await makeTempDir("mokun-pgroup-abort-"));
    const controller = new AbortController();
    const run = execFileInProcessGroup(helper.script, [], {
      timeout: 60_000,
      signal: controller.signal,
      killGraceMs: 100
    });
    const [child, grandchild] = await recordedPids(helper.pids);
    controller.abort();
    await expect(run).rejects.toThrow(/cancelled/);
    expect(processAlive(child!)).toBe(false);
    await vi.waitFor(() => expect(processAlive(grandchild!)).toBe(false), { timeout: 5_000 });
  });

  it("kills groups still running when this process exits", async () => {
    const helper = await stubbornHelper(await makeTempDir("mokun-pgroup-exit-"));
    const run = execFileInProcessGroup(helper.script, [], { timeout: 60_000 });
    expect(process.listeners("exit")).toContain(killLiveProcessGroups);
    const [child, grandchild] = await recordedPids(helper.pids);
    killLiveProcessGroups(); // what the exit hook runs
    await expect(run).rejects.toThrow(/SIGKILL/);
    expect(processAlive(child!)).toBe(false);
    await vi.waitFor(() => expect(processAlive(grandchild!)).toBe(false), { timeout: 5_000 });
  });
});

describe("windows tree kill", () => {
  it("asks taskkill for the whole tree, forced only beyond SIGTERM", () => {
    expect(windowsTaskkillArgs(42, "SIGTERM")).toEqual(["/PID", "42", "/T"]);
    expect(windowsTaskkillArgs(42, "SIGKILL")).toEqual(["/PID", "42", "/T", "/F"]);
  });
});
