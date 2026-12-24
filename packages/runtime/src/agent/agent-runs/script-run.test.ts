import { readFile } from "node:fs/promises";
import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { killLiveProcessGroups } from "../../platform/process-group.js";
import { BoundedOutput, runAgentScript } from "./script-run.js";

let previous: string | undefined;
beforeEach(() => {
  previous = process.env.MOKUN_OS_SHELL_SANDBOX;
  // The plan owner is exercised elsewhere; here the shell itself is what runs.
  process.env.MOKUN_OS_SHELL_SANDBOX = "off";
});
afterEach(() => {
  if (previous === undefined) delete process.env.MOKUN_OS_SHELL_SANDBOX;
  else process.env.MOKUN_OS_SHELL_SANDBOX = previous;
});

describe("runAgentScript", () => {
  it("runs in the given folder and returns both streams and the exit code", async () => {
    const cwd = await makeTempDir("mokun-script-");
    const ok = await runAgentScript({ command: "pwd; echo err 1>&2", cwd });
    expect(ok.exitCode).toBe(0);
    expect(ok.stdout.trim().endsWith(cwd.split("/").pop()!)).toBe(true);
    expect(ok.stderr.trim()).toBe("err");
    const failed = await runAgentScript({ command: "echo bad 1>&2; exit 3", cwd });
    expect(failed).toMatchObject({ exitCode: 3, stdout: "" });
    expect(failed.stderr.trim()).toBe("bad");
  });
});

/** Records its pid, ignores SIGTERM and hangs. */
const STUBBORN = "trap '' TERM; echo $$ > pid; while :; do sleep 1; done";

async function recordedPid(cwd: string): Promise<number> {
  return vi.waitFor(
    async () => {
      const pid = Number((await readFile(path.join(cwd, "pid"), "utf8")).trim() || Number.NaN);
      expect(pid).toBeGreaterThan(0);
      return pid;
    },
    { timeout: 10_000 }
  );
}

const gone = (pid: number) =>
  vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow(), { timeout: 10_000 });

describe.skipIf(process.platform === "win32")("a script that is stopped", () => {
  it("is gone after an abort, even when it ignores SIGTERM", async () => {
    const cwd = await makeTempDir("mokun-script-abort-");
    const controller = new AbortController();
    const run = runAgentScript({ command: STUBBORN, cwd, signal: controller.signal });
    const pid = await recordedPid(cwd);
    controller.abort();
    await expect(run).resolves.toMatchObject({ exitCode: -1, failure: "cancelled" });
    await gone(pid);
  });

  it("is ended by the process exit hook", async () => {
    const cwd = await makeTempDir("mokun-script-exit-");
    const run = runAgentScript({ command: STUBBORN, cwd });
    const pid = await recordedPid(cwd);
    expect(process.listeners("exit")).toContain(killLiveProcessGroups);
    killLiveProcessGroups(); // what the exit hook runs
    await run;
    await gone(pid);
  });

  it("never starts once aborted", async () => {
    const cwd = await makeTempDir("mokun-script-early-");
    await expect(
      runAgentScript({ command: "echo ran", cwd, signal: AbortSignal.abort() })
    ).resolves.toMatchObject({ exitCode: -1, stdout: "", failure: "cancelled before start" });
  });
});

describe("BoundedOutput", () => {
  it("decodes a multibyte character split across chunks", () => {
    const out = new BoundedOutput();
    const bytes = Buffer.from("grüße 日本語 😀", "utf8");
    for (let i = 0; i < bytes.length; i += 1) out.write(bytes.subarray(i, i + 1));
    expect(out.text()).toBe("grüße 日本語 😀");
  });

  it("keeps the head and the tail past the cap, marks the cut and never splits an emoji", () => {
    const out = new BoundedOutput(100);
    out.write(Buffer.from("HEAD" + "😀".repeat(200) + "x".repeat(300) + "TAIL", "utf8"));
    const text = out.text();
    expect(text.startsWith("HEAD")).toBe(true);
    expect(text.endsWith("TAIL")).toBe(true);
    expect(text).toMatch(/\[\.\.\. \d+ characters omitted \.\.\.\]/);
    expect(text).not.toMatch(
      /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u
    );
    expect(text.length).toBeLessThan(200);
  });

  it("keeps the last lines of a long stream arriving in many chunks", () => {
    const out = new BoundedOutput(1000);
    for (let i = 0; i < 500; i += 1) out.write(Buffer.from(`line ${i}\n`));
    const text = out.text();
    expect(text).toContain("line 0\n");
    expect(text.trimEnd().endsWith("line 499")).toBe(true);
    expect(text).toContain("omitted");
  });
});
