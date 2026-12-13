import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { HOST_ONLY_ENV_KEYS } from "../platform/host-only-env.js";

import { makeTempDir } from "@mokun/core/test-support";
import { runCommandHook } from "./hook-command.js";

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitUntilGone(pid: number, withinMs: number): Promise<boolean> {
  const deadline = Date.now() + withinMs;
  while (Date.now() < deadline) {
    if (!isAlive(pid)) return true;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return !isAlive(pid);
}

describe.skipIf(process.platform === "win32")("runCommandHook timeout", () => {
  let grandchild: number | undefined;

  afterEach(() => {
    if (grandchild && isAlive(grandchild)) process.kill(grandchild, "SIGKILL");
    grandchild = undefined;
  });

  it("stops the whole process tree of a timed-out project hook", async () => {
    const root = await makeTempDir("mokun-hook-command-");
    const pidFile = path.join(root, "grandchild.pid");
    const result = await runCommandHook(
      {
        type: "command",
        command: 'sleep 30 & echo $! > "$PIDFILE"; wait',
        env: { PIDFILE: pidFile },
        timeoutMs: 500
      },
      root,
      { hook_event_name: "Stop" },
      "project-host"
    );

    expect(result.systemMessage).toContain("timed out");
    grandchild = Number(readFileSync(pidFile, "utf8").trim());
    expect(grandchild).toBeGreaterThan(1);
    expect(await waitUntilGone(grandchild, 3_000)).toBe(true);
  });
});

describe.skipIf(process.platform === "win32")("runCommandHook environment", () => {
  it("does not hand the host's own node variables to a project hook", async () => {
    const root = await makeTempDir("mokun-hook-env-");
    const out = path.join(root, "env.txt");
    const previous = HOST_ONLY_ENV_KEYS.map((key) => [key, process.env[key]] as const);
    for (const key of HOST_ONLY_ENV_KEYS) process.env[key] = "host-value";
    try {
      const probes = HOST_ONLY_ENV_KEYS.map((key) => `\${${key}-unset}`).join(" ");
      await runCommandHook(
        {
          type: "command",
          command: `echo "${probes} \${KEEP}" > "$OUT"`,
          env: { OUT: out, KEEP: "kept" },
          timeoutMs: 5_000
        },
        root,
        { hook_event_name: "Stop" },
        "project-host"
      );
    } finally {
      for (const [key, value] of previous) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
    expect(readFileSync(out, "utf8").trim()).toBe(
      `${HOST_ONLY_ENV_KEYS.map(() => "unset").join(" ")} kept`
    );
  });
});
