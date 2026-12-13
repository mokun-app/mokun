import { describe, expect, it } from "vitest";

import { opClass, recordDuration, resolveDeadline } from "../utils/learned-deadline.js";
import {
  GIT_HOOK_CEILING_MS,
  GIT_LOCAL_CEILING_MS,
  execFileLearned,
  gitDeadline,
  gitHookDeadline,
  upcomingDeadlineMs
} from "./learned-exec.js";

const SLEEP = ["-e", "setTimeout(() => undefined, 10_000)"];

async function rejection(run: Promise<unknown>): Promise<Error & { killed?: boolean }> {
  try {
    await run;
  } catch (error) {
    return error as Error & { killed?: boolean };
  }
  throw new Error("expected the call to reject");
}

describe("gitDeadline", () => {
  it("keys the class by operation only and keeps the site constant as prior and floor", () => {
    const spec = gitDeadline("status", 5_000);
    expect(spec).toEqual({
      key: opClass("git", "status"),
      priorMs: 5_000,
      ceilingMs: GIT_LOCAL_CEILING_MS
    });
  });
});

describe("gitHookDeadline", () => {
  it("starts at the site's wait and cannot be learned below it", () => {
    const spec = gitHookDeadline("hook-fast", 90_000);
    expect(spec).toMatchObject({
      priorMs: 90_000,
      floorMs: 90_000,
      ceilingMs: GIT_HOOK_CEILING_MS
    });
    for (let i = 0; i < 30; i++) recordDuration(spec.key, 200, "ok");
    expect(upcomingDeadlineMs(gitHookDeadline("hook-fast", 90_000))).toBe(90_000);
  });

  it("waits for headroom over the slowest run seen, up to the hook cap", () => {
    const first = gitHookDeadline("hook-slow", 90_000);
    recordDuration(first.key, 90_000, "timeout");
    // 2 x the cut as the new start, doubled for the one timeout.
    expect(upcomingDeadlineMs(gitHookDeadline("hook-slow", 90_000))).toBe(360_000);
    recordDuration(first.key, 150_000, "ok");
    expect(upcomingDeadlineMs(gitHookDeadline("hook-slow", 90_000))).toBe(300_000);
    recordDuration(first.key, 700_000, "ok");
    expect(upcomingDeadlineMs(gitHookDeadline("hook-slow", 90_000))).toBe(GIT_HOOK_CEILING_MS);
  });
});

describe("execFileLearned", () => {
  it("cuts at the prior, marks the error killed, and backs the next deadline off", async () => {
    const learn = { key: opClass("test-exec", "host-sleeper"), priorMs: 250, ceilingMs: 5_000 };
    const failure = await rejection(execFileLearned(process.execPath, SLEEP, {}, learn));
    expect(failure.killed).toBe(true);
    expect(failure.message).toContain("cut at 250 ms (prior)");
    expect(failure).toMatchObject({ cutAfterMs: 250 });
    const next = await rejection(execFileLearned(process.execPath, SLEEP, {}, learn));
    expect(next.message).toContain("cut at 500 ms (prior, backed off ×2)");
  });

  it("learns from completed runs, a non-zero exit included, but not from a spawn failure", async () => {
    const learn = { key: opClass("test-exec", "host-exit"), priorMs: 4_000, ceilingMs: 9_000 };
    const bounds = { floorMs: 4_000, ceilingMs: 9_000, priorMs: 4_000 };
    await expect(
      execFileLearned(process.execPath, ["-e", "process.exit(3)"], {}, learn)
    ).rejects.toMatchObject({ code: 3 });
    await expect(
      execFileLearned("/nonexistent/mokun-test-binary", [], {}, learn)
    ).rejects.toMatchObject({ code: "ENOENT" });
    expect(resolveDeadline(learn.key, bounds).samples).toBe(1);
    const ok = await execFileLearned(process.execPath, ["-e", "console.log('hi')"], {}, learn);
    expect(ok.stdout.trim()).toBe("hi");
    expect(resolveDeadline(learn.key, bounds).samples).toBe(2);
  });

  it("raises the deadline of a class whose recorded runs are slower than the prior", async () => {
    const learn = { key: opClass("test-exec", "host-slow"), priorMs: 100, ceilingMs: 5_000 };
    for (let i = 0; i < 25; i++) recordDuration(learn.key, 400, "ok");
    const failure = await rejection(execFileLearned(process.execPath, SLEEP, {}, learn));
    expect(failure.message).toContain("cut at 800 ms (learned)");
  });
});
