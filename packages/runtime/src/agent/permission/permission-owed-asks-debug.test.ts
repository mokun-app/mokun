import { chmodSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PermissionPolicyEngine } from "../../permissions/policy-engine.js";
import { codeOutsideSandboxApproved } from "../../tools/approval/unsandboxed-code-approval.js";
import { createPermissionMiddleware } from "./permission-middleware.js";
import { type PermissionController } from "./permission-ask-types.js";

const sandbox = vi.hoisted(() => ({ mode: "prefer", active: true }));
const missing = vi.hoisted(() => new Set<string>());

vi.mock("../../sandbox/sandbox-runtime-config.js", async (importActual) => ({
  ...(await importActual<typeof import("../../sandbox/sandbox-runtime-config.js")>()),
  getShellSandboxRuntimeConfig: () => ({ mode: sandbox.mode })
}));
vi.mock("../../sandbox/sandbox-platform.js", async (importActual) => ({
  ...(await importActual<typeof import("../../sandbox/sandbox-platform.js")>()),
  isOsShellSandboxActive: () => sandbox.active
}));

vi.mock("../../platform/user-tool-env.js", async (importActual) => ({
  ...(await importActual<typeof import("../../platform/user-tool-env.js")>()),
  findUserTool: (name: string) => (missing.has(name) ? null : `/opt/tools/${name}`)
}));

const root = makeTempDirSync("debug-ask-");
for (const name of ["plan.py", "main.go", "beds", "fares.test.js"])
  writeFileSync(path.join(root, name), "");
chmodSync(path.join(root, "beds"), 0o755);

async function runWith(args: Record<string, unknown>, answer = true) {
  const ask = vi.fn<PermissionController["ask"]>(async () => answer);
  const approved: boolean[] = [];
  const run = vi.fn(async () => {
    approved.push(codeOutsideSandboxApproved());
    return "ran";
  });
  const guarded = createPermissionMiddleware(
    new PermissionPolicyEngine([{ id: "allow-all", decision: "allow" }]),
    { ask },
    { debug_program: "low" },
    undefined,
    undefined,
    undefined,
    root
  )(run)!;
  const result = await guarded({
    id: "debug-ask",
    type: "function",
    function: { name: "debug_program", arguments: JSON.stringify(args) }
  });
  return { ask, run, result, approved };
}

describe("starting a program in the debugger", () => {
  beforeEach(() => {
    Object.assign(sandbox, { mode: "prefer", active: true });
    missing.clear();
  });

  it.each(["beds", "main.go"])(
    "asks before %s runs outside the sandbox, even under an allow-all rule",
    async (program) => {
      const { ask, approved } = await runWith({ action: "launch", program });
      expect(ask).toHaveBeenCalledTimes(1);
      expect(ask.mock.calls[0]![3]?.forceDialog).toBe(true);
      expect(approved).toEqual([true]);
    }
  );

  it("does not start what the user declined", async () => {
    const { run, result } = await runWith({ action: "launch", program: "beds" }, false);
    expect(run).not.toHaveBeenCalled();
    expect(result).toContain("denied");
  });

  it("asks nothing for Python, which stays inside the sandbox", async () => {
    const { ask, approved } = await runWith({ action: "launch", program: "plan.py" });
    expect(ask).not.toHaveBeenCalled();
    expect(approved).toEqual([false]);
  });

  it("asks for Python too where no sandbox exists", async () => {
    sandbox.active = false;
    expect((await runWith({ action: "launch", program: "plan.py" })).ask).toHaveBeenCalledTimes(1);
  });

  it("asks once per start: neither for a step nor for one the handler refuses", async () => {
    expect((await runWith({ action: "step" })).ask).not.toHaveBeenCalled();
    missing.add("dlv");
    for (const program of ["gone", "fares.test.js", "main.go"]) {
      expect((await runWith({ action: "launch", program })).ask, program).not.toHaveBeenCalled();
    }
  });

  it("asks nothing when the user turned the sandbox off", async () => {
    sandbox.mode = "off";
    expect((await runWith({ action: "launch", program: "beds" })).ask).not.toHaveBeenCalled();
  });
});
