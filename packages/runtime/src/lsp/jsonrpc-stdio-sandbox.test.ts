import { afterEach, describe, expect, it, vi } from "vitest";

const plan = vi.hoisted(() => ({
  resolveShellSpawnPlan: vi.fn(),
  mode: "prefer" as "prefer" | "off"
}));
vi.mock("../sandbox/resolve-shell-spawn-plan.js", () => ({
  resolveShellSpawnPlan: plan.resolveShellSpawnPlan
}));
vi.mock("../sandbox/sandbox-runtime-config.js", () => ({
  getShellSandboxRuntimeConfig: () => ({ mode: plan.mode })
}));

import { JsonRpcStdioTransport } from "./jsonrpc-stdio.js";

describe("JsonRpcStdioTransport sandboxWorkspace", () => {
  afterEach(() => {
    plan.resolveShellSpawnPlan.mockReset();
    plan.mode = "prefer";
  });

  it("spawns the sandbox plan's argv, not the workspace binary directly", async () => {
    const responder = `
      process.stdin.once("data", () => {
        const body = JSON.stringify({ jsonrpc: "2.0", id: 1, result: "from-plan" });
        process.stdout.write("Content-Length: " + Buffer.byteLength(body) + "\\r\\n\\r\\n" + body);
      });`;
    plan.resolveShellSpawnPlan.mockImplementation((input: { env: NodeJS.ProcessEnv }) => ({
      argv: [process.execPath, "-e", responder],
      env: input.env,
      sandboxed: true
    }));
    const transport = new JsonRpcStdioTransport();
    await transport.spawn({
      command: "/work/repo/.venv/bin/pylsp",
      args: ["--check-parent-process"],
      sandboxWorkspace: "/work/repo"
    });

    expect(plan.resolveShellSpawnPlan).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceRoot: "/work/repo",
        directArgv: ["/work/repo/.venv/bin/pylsp", "--check-parent-process"]
      })
    );
    await expect(transport.request("ping", {}, 5_000)).resolves.toBe("from-plan");
    await transport.shutdown();
  });

  it("sandboxes a PATH-resolved server and passes its install dirs read-only", async () => {
    plan.resolveShellSpawnPlan.mockImplementation((input: { env: NodeJS.ProcessEnv }) => ({
      argv: [process.execPath, "-e", "setTimeout(() => {}, 2000)"],
      env: input.env,
      sandboxed: true
    }));
    const transport = new JsonRpcStdioTransport();
    await transport.spawn({
      command: "/usr/local/bin/rust-analyzer",
      sandboxWorkspace: "/work/repo",
      extraReadOnlyPaths: ["/usr/local/bin"]
    });
    expect(plan.resolveShellSpawnPlan).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceRoot: "/work/repo",
        extraReadOnlyPaths: ["/usr/local/bin"]
      })
    );
    transport.kill();
  });

  it("refuses to start a server when the plan is a passthrough", async () => {
    plan.resolveShellSpawnPlan.mockImplementation((input: { env: NodeJS.ProcessEnv }) => ({
      argv: [process.execPath, "-e", "process.exit(0)"],
      env: input.env,
      sandboxed: false,
      passthroughReason: "bwrap unavailable"
    }));
    const transport = new JsonRpcStdioTransport();
    expect(() =>
      transport.spawn({ command: "/usr/local/bin/gopls", sandboxWorkspace: "/work/repo" })
    ).toThrow(/language server not started: no OS sandbox/);
  });

  it("starts a server when the user turned the sandbox off", async () => {
    plan.mode = "off";
    plan.resolveShellSpawnPlan.mockImplementation((input: { env: NodeJS.ProcessEnv }) => ({
      argv: [process.execPath, "-e", "process.exit(0)"],
      env: input.env,
      sandboxed: false,
      passthroughReason: "sandbox mode off"
    }));
    const transport = new JsonRpcStdioTransport();
    expect(() =>
      transport.spawn({ command: "/usr/local/bin/gopls", sandboxWorkspace: "/work/repo" })
    ).not.toThrow();
    transport.kill();
  });

  it("fails the spawn when the required sandbox is unavailable", async () => {
    plan.resolveShellSpawnPlan.mockImplementation(() => {
      throw new Error("OS shell sandbox is required but bubblewrap (bwrap) is unavailable.");
    });
    const transport = new JsonRpcStdioTransport();
    expect(() =>
      transport.spawn({
        command: "/work/repo/node_modules/.bin/tsls",
        sandboxWorkspace: "/work/repo"
      })
    ).toThrow(/sandbox is required/);
  });
});
