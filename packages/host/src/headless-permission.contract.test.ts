import { describe, expect, it, vi } from "vitest";
import {
  createPermissionMiddleware,
  PermissionPolicyEngine,
  formatPermissionRejection,
  resolvePermissionAskPreflight,
  type ProviderToolCall
} from "@mokun/runtime";

import { headlessRefusal, resolveHeadlessPermissionAsk } from "./headless-permission.js";

/**
 * Headless/GUI share the runtime permission verdict (Phase 2/4).
 * This CLI-side contract pins that headless-style auto-approve still
 * hard-denies secret_write and still asks for flagged destructives.
 */
describe("headless permission transport contract", () => {
  const workspaceRoot = "/tmp/mokun-headless-ws";

  it("asks for secret_write under shellAutoApprove", () => {
    const verdict = resolvePermissionAskPreflight({
      toolName: "shell_exec",
      toolArgumentsJson: JSON.stringify({
        command: `echo "OPENAI_API_KEY=sk-abcdefghijklmnopqrstuvwxyz012345" >> .env.local`
      }),
      askReason: "",
      workspaceRoot,
      osSandboxActive: false,
      shellAutoApprove: true,
      allowedCommands: []
    });
    expect(verdict.kind).toBe("ask");
  });

  it("asks for flagged destructive even with shellAutoApprove", () => {
    const verdict = resolvePermissionAskPreflight({
      toolName: "shell_exec",
      toolArgumentsJson: JSON.stringify({ command: "rm -rf node_modules" }),
      askReason: "",
      workspaceRoot,
      osSandboxActive: false,
      shellAutoApprove: true,
      allowedCommands: ["rm"]
    });
    expect(verdict.kind).toBe("ask");
  });

  it("allows ordinary commands under shellAutoApprove", () => {
    const verdict = resolvePermissionAskPreflight({
      toolName: "shell_exec",
      toolArgumentsJson: JSON.stringify({ command: "ls" }),
      askReason: "",
      workspaceRoot,
      osSandboxActive: false,
      shellAutoApprove: true,
      allowedCommands: []
    });
    expect(verdict.kind).toBe("allow");
  });
});

describe("headless permission: a removal of what the run created", () => {
  const ask = (command: string, owned: string[]) =>
    resolveHeadlessPermissionAsk({
      workspaceRoot: "/tmp/mokun-headless-ws",
      dangerouslySkipSandbox: true,
      toolCall: {
        id: "call-rm",
        type: "function",
        function: { name: "shell_exec", arguments: JSON.stringify({ command }) }
      },
      askReason: "",
      ownedResources: owned.map((name) => ({
        engine: "docker" as const,
        kind: "container" as const,
        name
      }))
    });

  it("runs it when the run's ledger names the container", () => {
    expect(ask("docker rm -f fixture-db-1", ["fixture-db-1"])).toBe(true);
  });

  it("refuses it for a container the run did not create", () => {
    expect(ask("docker rm -f fixture-db-1", ["fixture-db-2"])).toMatchObject({ allowed: false });
    expect(ask("docker rm -f fixture-db-1", [])).toMatchObject({ allowed: false });
  });
});

/** The real middleware over the real headless controller, every auto-approval on. */
describe("headless controller: a forced ask is refused with the reason", () => {
  const workspaceRoot = "/tmp/mokun-headless-ws";
  const call = (name: string, args: Record<string, unknown>): ProviderToolCall => ({
    id: `call-${name}`,
    type: "function",
    function: { name, arguments: JSON.stringify(args) }
  });
  const run = async (toolCall: ProviderToolCall) => {
    const ran = vi.fn(async () => "ran");
    const middleware = createPermissionMiddleware(
      new PermissionPolicyEngine([{ id: "allow-all", decision: "allow" }]),
      {
        ask: async (askedCall, reason, _lifecycle, askContext) =>
          resolveHeadlessPermissionAsk({
            workspaceRoot,
            dangerouslySkipSandbox: true,
            toolCall: askedCall,
            askReason: reason,
            ...(askContext ? { askContext } : {})
          })
      },
      { shell_wait: "low", workspace_browser_verify: "low", download_file: "medium" },
      undefined,
      undefined,
      undefined,
      workspaceRoot,
      undefined,
      undefined,
      () => ({
        osSandboxActive: true,
        shellAutoApprove: true,
        allowedCommands: [],
        approvalMode: "full-auto"
      }),
      undefined,
      undefined,
      async (asked) =>
        asked.function.name === "download_file"
          ? { key: "text", args: { text: "this download uses a URL from a web page" } }
          : undefined
    );
    return { result: await middleware(ran)!(toolCall), ran };
  };

  it.each([
    [
      "shell_wait to a public URL",
      call("shell_wait", { task_id: "t1", wait_for: "url", url: "https://example.com/health" })
    ],
    [
      "workspace_browser_verify with session state",
      call("workspace_browser_verify", {
        url: "https://bank.example/a",
        storage_state: "session"
      })
    ],
    [
      "download_file with a provenance ask",
      call("download_file", { url: "https://example.com/a.zip", path: "a.zip" })
    ]
  ])("%s is denied, not run, and says why", async (_name, toolCall) => {
    const { result, ran } = await run(toolCall);
    expect(ran).not.toHaveBeenCalled();
    expect(result).toContain("needs the user's approval");
    expect(result).toContain("this run cannot ask");
    expect(result).not.toContain("run cancelled");
  });

  it("still runs a shell_wait that stays on this machine", async () => {
    const { result } = await run(
      call("shell_wait", { task_id: "t1", wait_for: "url", url: "http://localhost:5173/" })
    );
    expect(result).toBe("ran");
  });
});

describe("headlessRefusal", () => {
  it("names the approval an ask needs, or the code the runtime gives", () => {
    expect(headlessRefusal(true)).toEqual({ allowed: false, code: "needs_user_approval" });
    expect(headlessRefusal(true, "workspace_file_access").code).toBe("needs_user_approval");
    expect(headlessRefusal(false)).toEqual({ allowed: false, code: "needs_user_approval" });
    expect(headlessRefusal(false, "workspace_file_access").code).toBe("workspace_file_access");
    expect(headlessRefusal(false, undefined, true)).toEqual({
      allowed: false,
      code: "needs_user_confirmation"
    });
  });

  it("tells the model an unattended flagged command was not run, not that the run was cancelled", () => {
    const verdict = resolveHeadlessPermissionAsk({
      workspaceRoot: "/tmp/mokun-headless-ws",
      dangerouslySkipSandbox: false,
      toolCall: {
        id: "c",
        type: "function",
        function: {
          name: "shell_exec",
          arguments: JSON.stringify({
            command: `echo "OPENAI_API_KEY=sk-abcdefghijklmnopqrstuvwxyz012345" >> .env.local`
          })
        }
      },
      askReason: ""
    });
    expect(verdict).toEqual({ allowed: false, code: "needs_user_confirmation" });
    const message = formatPermissionRejection("needs_user_confirmation");
    expect(message).toMatch(/not run/);
    expect(message).not.toMatch(/cancelled/);
  });
});
