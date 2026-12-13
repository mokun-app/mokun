import { describe, expect, it, vi } from "vitest";
import { APPROVAL_MODES, type ApprovalMode } from "../permissions/approval-mode.js";
import { PermissionPolicyEngine } from "../permissions/policy-engine.js";
import { lookupMcpToolRisk } from "../tools/mcp-tool-policy.js";
import { DEFAULT_TOOL_RISK_MAP } from "./orchestrator/tool-risk-map.js";
import type { ProviderToolCall } from "../provider/openai-compatible-gateway.js";
import { createPermissionMiddleware, type PermissionController } from "./permission-middleware.js";

const READ_ONLY_TOOL = "mcp_pantry_list_jars";
const WRITE_TOOL = "mcp_pantry_post_note";

function middlewareFor(
  mode: ApprovalMode,
  ask: PermissionController["ask"],
  allowedMcpTools: string[] = []
) {
  const middleware = createPermissionMiddleware(
    new PermissionPolicyEngine([]),
    { ask },
    DEFAULT_TOOL_RISK_MAP,
    undefined,
    undefined,
    undefined,
    "/ws",
    undefined,
    (name, context) => lookupMcpToolRisk(name, allowedMcpTools, context?.isMcpToolReadOnly),
    () => ({
      osSandboxActive: true,
      shellAutoApprove: true,
      allowedCommands: [],
      approvalMode: mode,
      isMcpToolReadOnly: (name: string) => name === READ_ONLY_TOOL
    })
  )!;
  return (run: (call: ProviderToolCall) => Promise<string>) => middleware(run)!;
}

const call = (name: string, args: Record<string, unknown>) => ({
  id: `${name}-1`,
  type: "function" as const,
  function: { name, arguments: JSON.stringify(args) }
});
const git = (args: Record<string, unknown>) => call("git", args);

describe("a call that publishes beyond this machine asks in every approval mode", () => {
  for (const mode of APPROVAL_MODES.filter((entry) => entry !== "plan")) {
    it(`${mode}: git push asks as a forced dialog that names branch and remote`, async () => {
      const ask = vi.fn<PermissionController["ask"]>(async () => true);
      const run = vi.fn(async () => "ran");

      await middlewareFor(mode, ask)(run)(
        git({ action: "push", remote: "upstream", branch: "beds" })
      );

      expect(ask).toHaveBeenCalledTimes(1);
      const [, reason, , context] = ask.mock.calls[0]!;
      expect(reason).toContain("push branch beds to upstream");
      expect(reason).toContain("outside this computer");
      expect(context?.forceDialog).toBe(true);
      expect(context?.prompt.rememberRule).toBeUndefined();
      expect(run).toHaveBeenCalledTimes(1);
    });

    it(`${mode}: a pull request create asks`, async () => {
      const ask = vi.fn<PermissionController["ask"]>(async () => true);

      await middlewareFor(mode, ask)(async () => "ran")(
        git({ action: "pr_review", operation: "create", title: "Add herb bed" })
      );

      expect(ask).toHaveBeenCalledTimes(1);
      expect(ask.mock.calls[0]![1]).toContain("pull request “Add herb bed”");
    });

    it(`${mode}: a tool its server does not declare read-only asks`, async () => {
      const ask = vi.fn<PermissionController["ask"]>(async () => true);

      await middlewareFor(mode, ask)(async () => "ran")(call(WRITE_TOOL, { text: "hi" }));

      expect(ask).toHaveBeenCalledTimes(1);
      expect(ask.mock.calls[0]![1]).toContain("not read-only");
      expect(ask.mock.calls[0]![3]?.forceDialog).toBe(true);
    });
  }

  it("full-auto: reads of git and of a read-only MCP tool run without a dialog", async () => {
    const ask = vi.fn<PermissionController["ask"]>(async () => true);
    const middleware = middlewareFor("full-auto", ask)(async () => "ran");

    for (const args of [
      { action: "status" },
      { action: "diff" },
      { action: "log" },
      { action: "pr_review", operation: "checks" }
    ]) {
      expect(await middleware(git(args))).toBe("ran");
    }
    expect(await middleware(call(READ_ONLY_TOOL, {}))).toBe("ran");
    expect(ask).not.toHaveBeenCalled();
  });

  it("an MCP tool on the user's always-allow list runs unasked, as in ask mode", async () => {
    const ask = vi.fn<PermissionController["ask"]>(async () => true);

    await middlewareFor("full-auto", ask, [WRITE_TOOL])(async () => "ran")(call(WRITE_TOOL, {}));

    expect(ask).not.toHaveBeenCalled();
  });

  it("does not run, and tells the model nothing was published, when the user declines", async () => {
    const run = vi.fn(async () => "ran");

    const result = await middlewareFor("full-auto", async () => false)(run)(
      git({ action: "push" })
    );

    expect(run).not.toHaveBeenCalled();
    expect(result).toContain("nothing was published");
  });

  it("is refused without a dialog in plan mode", async () => {
    const ask = vi.fn<PermissionController["ask"]>(async () => true);
    const run = vi.fn(async () => "ran");

    await middlewareFor("plan", ask)(run)(git({ action: "push" }));

    expect(ask).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
  });
});
