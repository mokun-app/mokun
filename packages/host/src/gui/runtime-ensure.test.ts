import type { ChildProcess } from "node:child_process";
import os from "node:os";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hashWorkspace } from "@mokun/runtime";
import { makeTempDirSync } from "@mokun/core/test-support";

import { ensureRuntime, type EnsureInput } from "./runtime-ensure.js";
import { spawnFakeRuntime } from "./test-support/spawn-fake-runtime.js";

let home: string;
let workspace: string;
let children: ChildProcess[] = [];

beforeEach(() => {
  home = makeTempDirSync("mokun-ensure-home-");
  workspace = makeTempDirSync("mokun-ensure-project-");
  vi.spyOn(os, "homedir").mockReturnValue(home);
});

afterEach(() => {
  for (const child of children) child.kill("SIGKILL");
  children = [];
  vi.restoreAllMocks();
});

function input(protocol = "1"): EnsureInput & { launch: ReturnType<typeof vi.fn> } {
  const launch = vi.fn(() => {
    const child = spawnFakeRuntime(home, [hashWorkspace(workspace), "code", "11", protocol]);
    children.push(child);
    return child;
  });
  return { workspace, mode: "code", launch, timeoutMs: 20_000 };
}

describe("ensureRuntime", () => {
  it("starts a runtime when none serves the folder, then attaches to it", async () => {
    const first = input();
    const started = await ensureRuntime(first);
    expect(started).toEqual({
      ok: true,
      warning: expect.stringContaining("another build"),
      ready: {
        port: expect.any(Number),
        pid: children[0]!.pid,
        token: "token-for-test",
        buildHash: "build-for-test",
        attached: false,
        instanceId: `instance-${children[0]!.pid}`,
        lifetime: "clients",
        features: ["views", "release"],
        protocolVersion: 1,
        sandboxFloor: null,
        modelCredential: "missing"
      }
    });

    const second = input();
    const attached = await ensureRuntime(second);
    expect(attached).toMatchObject({ ok: true, ready: { attached: true, pid: children[0]!.pid } });
    expect(second.launch).not.toHaveBeenCalled();
  }, 30_000);

  it("blocks on another protocol and starts nothing beside it", async () => {
    await ensureRuntime(input("99"));
    const second = input();
    expect(await ensureRuntime(second)).toMatchObject({ ok: false, code: "protocol_mismatch" });
    expect(second.launch).not.toHaveBeenCalled();
  }, 30_000);
});
