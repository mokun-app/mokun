import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";
import { activityStatusOf, type AgentState, type SessionActivity } from "@mokun/runtime";

import {
  CodeActivityFeed,
  parseLeaseActivity,
  startCodeActivityPublisher,
  toLeaseActivity
} from "./code-session-activity.js";
import { listCodeLeaseActivity, updateLeaseActivity } from "@mokun/runtime";
import { getRunDir, writeLockfile } from "@mokun/runtime";

const idle: SessionActivity = {
  status: "idle",
  generating: false,
  phase: "idle",
  pendingPermission: false,
  pendingUserInput: false
};
/** One chat's activity with its status word derived, as the runtime ships it. */
function act(patch: Partial<SessionActivity>): SessionActivity {
  const flags = { ...idle, ...patch };
  return { ...flags, status: activityStatusOf(flags) };
}
const running = act({ generating: true, phase: "streaming" });

beforeEach(() => {
  vi.spyOn(os, "homedir").mockReturnValue(makeTempDirSync("mokun-code-activity-"));
});
afterEach(() => vi.restoreAllMocks());

describe("lease activity wire", () => {
  it("publishes running, waiting and settled chats, and nothing else", () => {
    const out = toLeaseActivity({
      quiet: idle,
      busy: running,
      asking: act({ pendingPermission: true }),
      done: { ...idle, outcome: "completed" }
    });
    expect(Object.keys(out).sort()).toEqual(["asking", "busy", "done"]);
  });

  it("never carries the failure notice, which can quote paths", () => {
    const out = toLeaseActivity({
      broken: act({ phase: "failed", outcome: "failed", error: "ENOENT /Users/ada/repo/x.ts" })
    });
    expect(JSON.stringify(out)).not.toContain("ada");
    expect(out.broken).toEqual({
      status: "failed",
      generating: false,
      phase: "failed",
      pendingPermission: false,
      pendingUserInput: false,
      outcome: "failed"
    });
  });

  it("reads back only well-formed flags", () => {
    expect(parseLeaseActivity("nope")).toEqual({});
    expect(
      parseLeaseActivity({
        a: {
          generating: true,
          pendingPermission: "yes",
          outcome: "exploded",
          title: "/etc/passwd"
        },
        b: 3
      })
    ).toEqual({
      a: {
        status: "running",
        generating: true,
        phase: "idle",
        pendingPermission: false,
        pendingUserInput: false
      }
    });
  });
});

describe("a code runtime's lease", () => {
  const hash = "0123456789abcdef";

  it("carries the published activity of a live runtime with a listener", () => {
    writeLockfile(hash, 4100, "code", { companionListener: { port: 4101, token: "t" } });
    updateLeaseActivity(hash, "code", { s1: running });
    expect(listCodeLeaseActivity({ isAlive: () => true, selfPid: 0 })).toEqual([
      { projectId: hash, activity: { s1: running } }
    ]);
  });

  it("is skipped when the runtime is gone or serves no phone", () => {
    writeLockfile(hash, 4100, "code", { companionListener: { port: 4101, token: "t" } });
    updateLeaseActivity(hash, "code", { s1: running });
    expect(listCodeLeaseActivity({ isAlive: () => false, selfPid: 0 })).toEqual([]);
    writeLockfile("fedcba9876543210", 4200, "code");
    updateLeaseActivity("fedcba9876543210", "code", { s2: running });
    expect(
      listCodeLeaseActivity({ isAlive: () => true, selfPid: 0 }).map((row) => row.projectId)
    ).toEqual([hash]);
  });

  it("never rewrites a lease another process owns", () => {
    writeLockfile(hash, 4100, "code", { companionListener: { port: 4101, token: "t" } });
    const file = path.join(getRunDir(), `${hash}-code.json`);
    const foreign = { ...JSON.parse(readFileSync(file, "utf-8")), pid: process.pid + 1 };
    writeFileSync(file, JSON.stringify(foreign));
    updateLeaseActivity(hash, "code", { s1: running });
    expect(JSON.parse(readFileSync(file, "utf-8")).companionActivity).toBeUndefined();
  });
});

describe("startCodeActivityPublisher", () => {
  it("writes each change of the runtime's chats into its lease, once", () => {
    const hash = "0123456789abcdef";
    writeLockfile(hash, 4100, "code", { companionListener: { port: 4101, token: "t" } });
    const state = { current: { ...running } as SessionActivity };
    const store = {
      getState: () =>
        ({
          sessionId: "s1",
          generating: state.current.generating,
          isLoading: false,
          generationPhase: state.current.phase,
          pendingPermission: state.current.pendingPermission ? {} : undefined
        }) as unknown as AgentState
    };
    let notify = (): void => {};
    const sessionHost = {
      liveScopes: () => [{ store }],
      onActivityChange: (listener: () => void) => {
        notify = listener;
        return () => {};
      }
    };
    const stop = startCodeActivityPublisher({
      sessionHost: sessionHost as never,
      workspaceHash: hash,
      guiMode: "code"
    });
    const read = (): unknown =>
      listCodeLeaseActivity({ isAlive: () => true, selfPid: 0 })[0]?.activity;
    expect(read()).toMatchObject({ s1: { generating: true } });
    state.current = act({ pendingPermission: true });
    notify();
    expect(read()).toMatchObject({ s1: { pendingPermission: true } });
    state.current = idle;
    notify();
    expect(read()).toEqual({});
    stop();
  });
});

describe("CodeActivityFeed", () => {
  function feed(allow: () => boolean, rows: () => { projectId: string; activity: unknown }[]) {
    return new CodeActivityFeed({ allow, read: rows, pollMs: 3_600_000 });
  }

  it("merges every live code runtime's chats", () => {
    const f = feed(
      () => true,
      () => [
        { projectId: "a", activity: { s1: running } },
        { projectId: "b", activity: { s2: act({ pendingPermission: true }) } }
      ]
    );
    expect(Object.keys(f.current()).sort()).toEqual(["s1", "s2"]);
  });

  it("shows nothing while the Mac's code switch is off, and tells subscribers when it flips", () => {
    let on = false;
    const f = feed(
      () => on,
      () => [{ projectId: "a", activity: { s1: running } }]
    );
    const seen = vi.fn();
    f.subscribe(seen);
    expect(f.current()).toEqual({});
    on = true;
    f.refresh();
    expect(seen).toHaveBeenCalledTimes(1);
    expect(Object.keys(f.current())).toEqual(["s1"]);
    f.refresh(); // nothing moved: no broadcast
    expect(seen).toHaveBeenCalledTimes(1);
    on = false;
    f.refresh();
    expect(seen).toHaveBeenCalledTimes(2);
    expect(f.current()).toEqual({});
  });

  it("notices a lease file change on disk", async () => {
    const hash = "0123456789abcdef";
    mkdirSync(getRunDir(), { recursive: true });
    writeLockfile(hash, 4100, "code", { companionListener: { port: 4101, token: "t" } });
    const f = new CodeActivityFeed({
      allow: () => true,
      read: () => listCodeLeaseActivity({ isAlive: () => true, selfPid: 0 }),
      watchDirs: [getRunDir()],
      pollMs: 3_600_000
    });
    const seen = vi.fn();
    const unsubscribe = f.subscribe(seen);
    // The system may start watching a moment after `watch` returned and drop what came before,
    // so one write is not enough: the lease is written again until the feed notices.
    await vi.waitFor(
      () => {
        updateLeaseActivity(hash, "code", { s1: running });
        expect(seen).toHaveBeenCalled();
      },
      { timeout: 20_000, interval: 500 }
    );
    expect(Object.keys(f.current())).toEqual(["s1"]);
    unsubscribe();
  });
});
