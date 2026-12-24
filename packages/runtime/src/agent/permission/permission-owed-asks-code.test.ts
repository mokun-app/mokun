import { describe, expect, it, vi } from "vitest";

import { PermissionPolicyEngine } from "../../permissions/policy-engine.js";
import { approvedExternalReadRoots } from "../../tools/approval/external-read-approval.js";
import { unsandboxedCodeAllowed } from "../../tools/approval/unsandboxed-code-approval.js";
import { createPermissionMiddleware, type PermissionController } from "./permission-middleware.js";

const sandbox = vi.hoisted(() => ({ mode: "require", active: false }));

vi.mock("../../tools/shell-sandbox/sandbox-runtime-config.js", async (importActual) => ({
  ...(await importActual<typeof import("../../tools/shell-sandbox/sandbox-runtime-config.js")>()),
  getShellSandboxRuntimeConfig: () => ({ mode: sandbox.mode })
}));
vi.mock("../../tools/shell-sandbox/sandbox-platform.js", async (importActual) => ({
  ...(await importActual<typeof import("../../tools/shell-sandbox/sandbox-platform.js")>()),
  isOsShellSandboxActive: () => sandbox.active
}));

const analysis = (args: Record<string, unknown>) => ({
  id: "owed-code",
  type: "function" as const,
  function: { name: "run_analysis", arguments: JSON.stringify(args) }
});

function middleware(ask: PermissionController["ask"]) {
  return createPermissionMiddleware(
    new PermissionPolicyEngine([{ id: "allow-all", decision: "allow" }]),
    { ask },
    { run_analysis: "low" },
    undefined,
    undefined,
    undefined,
    "/tmp/ws"
  );
}

async function runWith(args: Record<string, unknown>, answer: boolean) {
  const ask = vi.fn<PermissionController["ask"]>(async () => answer);
  const allowed: boolean[] = [];
  const reads: string[][] = [];
  const run = vi.fn(async () => {
    allowed.push(unsandboxedCodeAllowed());
    reads.push(approvedExternalReadRoots());
    return "ran";
  });
  const result = await middleware(ask)(run)!(analysis(args));
  return { ask, run, result, allowed, reads };
}

describe("run_analysis code without an OS sandbox", () => {
  it("asks as a forced dialog even under an allow-all rule, and carries the approval to the run", async () => {
    Object.assign(sandbox, { mode: "require", active: false });
    const { ask, result, allowed } = await runWith({ code: "print(1)" }, true);
    expect(result).toBe("ran");
    expect(ask).toHaveBeenCalledTimes(1);
    expect(ask.mock.calls[0]![3]?.forceDialog).toBe(true);
    expect(allowed).toEqual([true]);
  });

  it("does not run when the user declines", async () => {
    Object.assign(sandbox, { mode: "prefer", active: false });
    const { run, result } = await runWith({ script: "analysis.py" }, false);
    expect(run).not.toHaveBeenCalled();
    expect(result).toContain("denied");
  });

  it("asks nothing when the call supplies no code", async () => {
    Object.assign(sandbox, { mode: "require", active: false });
    const { ask, result } = await runWith({ file: "data.csv" }, true);
    expect(result).toBe("ran");
    expect(ask).not.toHaveBeenCalled();
  });

  it("asks nothing when the OS sandbox is active or the user turned it off", async () => {
    for (const state of [
      { mode: "require", active: true },
      { mode: "off", active: false }
    ]) {
      Object.assign(sandbox, state);
      const { ask, result, allowed } = await runWith({ code: "print(1)" }, true);
      expect(result).toBe("ran");
      expect(ask).not.toHaveBeenCalled();
      expect(allowed).toEqual([state.mode === "off" || state.active]);
    }
  });

  it("one dialog carries both approvals when code also reads outside the workspace", async () => {
    Object.assign(sandbox, { mode: "require", active: false });
    const outside = "/tmp/outside-data/table.csv";
    const { ask, result, allowed, reads } = await runWith(
      { code: "print(1)", read: [outside] },
      true
    );
    expect(result).toBe("ran");
    expect(ask).toHaveBeenCalledTimes(1);
    expect(allowed).toEqual([true]);
    expect(reads[0]).not.toEqual([]);
  });
});
