import path from "node:path";
import { describe, expect, it } from "vitest";

import { existsSync, writeFileSync } from "node:fs";

import {
  describeUnavailable,
  runUserCommand,
  runUserCommandDetailed,
  runWithUserCommandAbort
} from "./run-user-command.js";
import { killLiveUserCommands } from "./user-command-supervision.js";
import { runContainedExecFile } from "./run-user-command.js";
import { buildUserToolEnv } from "../platform/user-tool-env.js";
import { runWithToolCallSignal } from "../utils/tool-call-context.js";
import { opClass, recordDuration, resolveDeadline } from "../utils/learned-deadline.js";
import { isLaunchdBaselinePath } from "../platform/login-shell-env.js";
import { makeTempDirSync } from "@mokun/core/test-support";

const LAUNCHD_BASELINE = "/usr/bin:/bin:/usr/sbin:/sbin";

/** A Dock-launched app: launchd PATH, no login shell reachable. */
const dockLaunchDeps = {
  execLoginEnv: () => {
    throw new Error("no login shell");
  },
  processEnv: { PATH: LAUNCHD_BASELINE } as NodeJS.ProcessEnv,
  execPath: "/Applications/Mokun.app/Contents/Resources/Resources/node",
  pathExists: (p: string) =>
    p === "/Applications/Mokun.app/Contents/Resources/Resources" || p === "/usr/bin"
};

describe("buildUserToolEnv", () => {
  it("escapes the launchd baseline PATH even when no login shell answers", () => {
    const env = buildUserToolEnv({}, dockLaunchDeps);
    // The regression: `node_modules/.bin/tsc` has a `#!/usr/bin/env node`
    // shebang, so a launchd-baseline PATH fails with "env: node: No such file".
    expect(isLaunchdBaselinePath(env.PATH)).toBe(false);
    expect(env.PATH?.split(path.delimiter)).toContain(
      "/Applications/Mokun.app/Contents/Resources/Resources"
    );
  });

  it("strips IPC descriptors that make child spawns fail with EBADF", () => {
    const env = buildUserToolEnv(
      {},
      {
        ...dockLaunchDeps,
        processEnv: {
          PATH: LAUNCHD_BASELINE,
          NODE_CHANNEL_FD: "17",
          NODE_CHANNEL_SERIALIZATION_MODE: "advanced",
          NODE_COMPILE_CACHE: "/host/node-compile-cache"
        } as NodeJS.ProcessEnv
      }
    );
    expect(env.NODE_CHANNEL_FD).toBeUndefined();
    expect(env.NODE_CHANNEL_SERIALIZATION_MODE).toBeUndefined();
    expect(env.NODE_COMPILE_CACHE).toBeUndefined();
  });

  it("applies caller extras on top", () => {
    const env = buildUserToolEnv({ npm_config_fund: "false" }, dockLaunchDeps);
    expect(env.npm_config_fund).toBe("false");
  });

  it("strips product-internal credential env keys (TSEC-3)", () => {
    const env = buildUserToolEnv(
      {},
      {
        ...dockLaunchDeps,
        processEnv: {
          PATH: LAUNCHD_BASELINE,
          MOKUN_IPC_TOKEN: "secret-token",
          MOKUN_SYNC_KEY: "secret",
          OAUTH_STATE_TOKEN: "secret",
          // Git tokens stay: git push needs them. Provider keys do not.
          GITHUB_TOKEN: "user-token",
          OPENAI_API_KEY: "user-key",
          AWS_SECRET_ACCESS_KEY: "aws-secret"
        } as NodeJS.ProcessEnv
      }
    );
    expect(env.MOKUN_IPC_TOKEN).toBeUndefined();
    expect(env.MOKUN_SYNC_KEY).toBeUndefined();
    expect(env.OAUTH_STATE_TOKEN).toBeUndefined();
    expect(env.GITHUB_TOKEN).toBe("user-token");
    expect(env.OPENAI_API_KEY).toBeUndefined();
    expect(env.AWS_SECRET_ACCESS_KEY).toBeUndefined();
  });
});

describe("runUserCommand", () => {
  it("resolves the exit code and output of a command that ran", async () => {
    const result = await runUserCommand(
      "/bin/sh",
      ["-c", "echo hi; exit 3"],
      process.cwd(),
      10_000
    );
    expect(result?.code).toBe(3);
    expect(result?.stdout.trim()).toBe("hi");
  });

  it("stops the whole process group when the verification scope is cancelled", async () => {
    const dir = makeTempDirSync("mokun-cmd-abort-");
    const marker = path.join(dir, "grandchild-finished");
    const controller = new AbortController();
    const started = Date.now();
    // The grandchild (sleep && touch) must die with the group, not outlive cancel.
    const pending = runWithUserCommandAbort(controller.signal, () =>
      runUserCommand("/bin/sh", ["-c", `(sleep 1.5 && touch '${marker}') & wait`], dir, 30_000)
    );
    setTimeout(() => controller.abort(), 200);
    await expect(pending).resolves.toBeNull();
    expect(Date.now() - started).toBeLessThan(1_500);
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    expect(existsSync(marker)).toBe(false);
  });

  it("stops with the tool call that started it when no scope is open", async () => {
    const dir = makeTempDirSync("mokun-cmd-toolstop-");
    const controller = new AbortController();
    const started = Date.now();
    const pending = runWithToolCallSignal(controller.signal, () =>
      runUserCommand("/bin/sh", ["-c", "sleep 5 & wait"], dir, 30_000)
    );
    setTimeout(() => controller.abort(), 200);
    await expect(pending).resolves.toBeNull();
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it("kills the commands still running when the host disposes its resources", async () => {
    const dir = makeTempDirSync("mokun-cmd-dispose-");
    const marker = path.join(dir, "survived");
    const pending = runUserCommand(
      "/bin/sh",
      ["-c", `(sleep 1 && touch '${marker}') & wait`],
      dir,
      30_000
    );
    await new Promise((resolve) => setTimeout(resolve, 300));
    killLiveUserCommands();
    await pending;
    await new Promise((resolve) => setTimeout(resolve, 1_300));
    expect(existsSync(marker)).toBe(false);
  });

  it("settles a finished command whose child process keeps the pipe open", async () => {
    const dir = makeTempDirSync("mokun-cmd-heldpipe-");
    const outcome = await runUserCommandDetailed(
      "/bin/sh",
      ["-c", "echo passed; sleep 20 &"],
      dir,
      15_000
    );
    expect(outcome.timedOut).toBe(false);
    expect(outcome.result).toMatchObject({ code: 0, stdout: "passed\n" });
  });

  it("keeps the end of a very long output, not all of it", async () => {
    const dir = makeTempDirSync("mokun-cmd-chatty-");
    const result = await runUserCommand(
      "/bin/sh",
      ["-c", "head -c 20000000 /dev/zero | tr '\\000' a; echo; echo verdict"],
      dir,
      30_000
    );
    expect(result?.stdout.length).toBeLessThanOrEqual(8 * 1024 * 1024);
    expect(result?.stdout.endsWith("a\nverdict\n")).toBe(true);
  });

  it("does not start a command in an already-cancelled scope", async () => {
    const controller = new AbortController();
    controller.abort();
    const result = await runWithUserCommandAbort(controller.signal, () =>
      runUserCommand("/bin/sh", ["-c", "echo never"], process.cwd(), 10_000)
    );
    expect(result).toBeNull();
  });

  it("resolves null when the command could not run at all", async () => {
    // "did not execute" must stay distinguishable from "executed and failed":
    // the QA gate uses that difference to avoid demanding impossible evidence.
    const result = await runUserCommand(
      "/nonexistent/mokun-test-binary",
      [],
      process.cwd(),
      10_000
    );
    expect(result).toBeNull();
  });

  it("resolves null for a bare command name and a non-executable file that cannot run", async () => {
    const dir = makeTempDirSync("mokun-cmd-noexec-");
    writeFileSync(path.join(dir, "plain.txt"), "not a program\n", { mode: 0o644 });
    expect(await runUserCommand("mokun-no-such-tool", [], dir, 10_000)).toBeNull();
    expect(await runUserCommand("./plain.txt", [], dir, 10_000)).toBeNull();
  });

  it("keeps a nested 126/127 as the real exit code of a command that ran", async () => {
    const dir = makeTempDirSync("mokun-cmd-nested-");
    writeFileSync(path.join(dir, "inner.sh"), "echo inner\n", { mode: 0o644 });
    writeFileSync(
      path.join(dir, "outer.sh"),
      '#!/bin/sh\n./inner.sh\ncode=$?\necho "inner exited $code"\nexit $code\n',
      { mode: 0o755 }
    );
    writeFileSync(path.join(dir, "missing.sh"), "#!/bin/sh\nexec mokun-no-such-tool\n", {
      mode: 0o755
    });
    const denied = await runUserCommand("./outer.sh", [], dir, 10_000);
    expect(denied?.code).toBe(126);
    expect(denied?.stdout).toContain("inner exited 126");
    expect((await runUserCommand("./missing.sh", [], dir, 10_000))?.code).toBe(127);
  });
});

describe("learned command deadlines", () => {
  const SLEEP = ["-e", "setTimeout(() => undefined, 10_000)"];
  const CHATTY = ["-e", "setInterval(() => console.log('x'), 20)"];
  // A shell, not Node: its first line comes long before the deadline even on a loaded machine.
  const PRINT_THEN_SLEEP = ["-c", "echo x; exec sleep 10"];

  it("cuts at the prior, names the cut, and grows the next deadline after a timeout", async () => {
    const spec = { key: opClass("test-cmd", "sleeper"), priorMs: 1_500, ceilingMs: 5_000 };
    const first = await runUserCommandDetailed(process.execPath, CHATTY, process.cwd(), spec);
    expect(first).toMatchObject({ result: null, timedOut: true, cut: "cut at 1500 ms (prior)" });
    expect(first.stalled).toBeUndefined();
    expect(describeUnavailable("sleeper", first)).toBe(
      "sleeper timed out (cut at 1500 ms (prior))"
    );

    const bounds = { floorMs: 1_500, ceilingMs: 5_000, priorMs: 1_500 };
    expect(resolveDeadline(spec.key, bounds)).toMatchObject({ ms: 3_000, backoff: 1 });
    const second = await runUserCommandDetailed(process.execPath, CHATTY, process.cwd(), spec);
    expect(second.cut).toBe("cut at 3000 ms (prior, backed off ×2)");
  });

  it("calls a command silent for most of the deadline stalled, names the silence and keeps the deadline", async () => {
    const spec = { key: opClass("test-cmd", "hanger"), priorMs: 1_500, ceilingMs: 5_000 };
    const outcome = await runUserCommandDetailed("/bin/sh", PRINT_THEN_SLEEP, process.cwd(), spec);
    expect(outcome).toMatchObject({ result: null, timedOut: true, stalled: true });
    expect(outcome.cut).toMatch(/^cut at 1500 ms \(prior\); no output for the last [\d.]+ m?s$/);
    expect(
      resolveDeadline(spec.key, { floorMs: 1_500, ceilingMs: 5_000, priorMs: 1_500 })
    ).toMatchObject({ ms: 1_500, backoff: 0, samples: 0 });
  });

  it("derives the deadline from recorded durations once enough exist", async () => {
    const spec = { key: opClass("test-cmd", "recorded"), priorMs: 100, ceilingMs: 5_000 };
    for (let i = 0; i < 25; i++) recordDuration(spec.key, 400, "ok");
    const outcome = await runUserCommandDetailed(process.execPath, CHATTY, process.cwd(), spec);
    expect(outcome.cut).toBe("cut at 800 ms (learned)");
  });

  it("records a finished command as a sample and reports no cut", async () => {
    const spec = { key: opClass("test-cmd", "finisher"), priorMs: 5_000, ceilingMs: 9_000 };
    const outcome = await runUserCommandDetailed("/bin/sh", ["-c", "exit 2"], process.cwd(), spec);
    expect(outcome).toMatchObject({ result: { code: 2 }, timedOut: false });
    expect(outcome.cut).toBeUndefined();
    expect(describeUnavailable("finisher", outcome)).toBe("finisher unavailable");
    expect(
      resolveDeadline(spec.key, { floorMs: 5_000, ceilingMs: 9_000, priorMs: 5_000 }).samples
    ).toBe(1);
  });

  it("applies the same learned deadline to a contained exec and names the cut in its error", async () => {
    const spec = { key: opClass("test-exec", "sleeper"), priorMs: 250, ceilingMs: 5_000 };
    await expect(
      runContainedExecFile(process.execPath, SLEEP, { cwd: process.cwd(), learn: spec })
    ).rejects.toThrow(/timed out \(cut at 250 ms \(prior\)\)/);
    await expect(
      runContainedExecFile(process.execPath, SLEEP, { cwd: process.cwd(), learn: spec })
    ).rejects.toThrow(/cut at 500 ms \(prior, backed off ×2\)/);
  });
});
