import { realpath, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { finalizeShellGovernance, prepareShellGovernance } from "./shell-governance.js";
import {
  noteSessionFileWrite,
  registerActiveSessionWriteScope,
  resetSessionWriteConflictRegistryForTests
} from "../workspace-write/session-write-conflict.js";
import { makeTempDir } from "@mokun/core/test-support";

function call(name: string, args: Record<string, unknown>): ProviderToolCall {
  return { id: `c-${name}`, type: "function", function: { name, arguments: JSON.stringify(args) } };
}

const roots: string[] = [];

afterEach(async () => {
  resetSessionWriteConflictRegistryForTests();
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function startBackgroundTask(workspaceRoot: string, taskId: string): Promise<void> {
  const start = call("shell_start", { command: "touch out.txt" });
  const context = await prepareShellGovernance({ workspaceRoot, toolCall: start });
  expect(context.ghost).toBeDefined();
  await finalizeShellGovernance({
    workspaceRoot,
    toolCall: start,
    context,
    output: JSON.stringify({ success: true, task_id: taskId, status: "running" })
  });
}

describe("finalizeShellGovernance — finished background task effects", () => {
  for (const collector of [
    call("shell_wait", { task_id: "shell_7" }),
    call("shell_task", { action: "wait", task_id: "shell_7" }),
    call("shell_task", { action: "read", task_id: "shell_7" })
  ]) {
    it(`attaches effects when ${collector.function.name} ${collector.function.arguments} sees the task finish`, async () => {
      const workspaceRoot = await makeTempDir("mokun-shell-gov-");
      roots.push(workspaceRoot);
      await startBackgroundTask(workspaceRoot, "shell_7");
      await writeFile(path.join(workspaceRoot, "out.txt"), "done\n");

      const touched: string[] = [];
      const finished = JSON.stringify({ success: true, task_id: "shell_7", status: "completed" });
      const output = await finalizeShellGovernance({
        workspaceRoot,
        toolCall: collector,
        context: {},
        output: finished,
        onTouched: (p) => touched.push(p)
      });

      expect(touched).toEqual(["out.txt"]);
      expect(output).not.toBe(finished);
    });
  }

  it("does not attach effects for a shell_task list call", async () => {
    const workspaceRoot = await makeTempDir("mokun-shell-gov-");
    roots.push(workspaceRoot);
    await startBackgroundTask(workspaceRoot, "shell_8");
    await writeFile(path.join(workspaceRoot, "out.txt"), "done\n");

    const touched: string[] = [];
    await finalizeShellGovernance({
      workspaceRoot,
      toolCall: call("shell_task", { action: "list", task_id: "shell_8" }),
      context: {},
      output: JSON.stringify({ success: true, task_id: "shell_8", status: "completed" }),
      onTouched: (p) => touched.push(p)
    });
    expect(touched).toEqual([]);
  });
});

describe("prepareShellGovernance", () => {
  it("leaves out what another chat writes while the snapshot is taken", async () => {
    const workspaceRoot = await realpath(await makeTempDir("mokun-shell-gov-"));
    roots.push(workspaceRoot);
    const scope = { repoRoot: workspaceRoot, effectiveRoot: workspaceRoot };
    registerActiveSessionWriteScope({ sessionId: "other", ...scope });
    registerActiveSessionWriteScope({ sessionId: "own", ...scope });

    const toolCall = call("shell_exec", { command: "touch own.txt" });
    const preparing = prepareShellGovernance({
      workspaceRoot,
      toolCall,
      sessionWrites: { sessionId: "own", repoRoot: workspaceRoot }
    });
    noteSessionFileWrite({ sessionId: "other", ...scope, filePath: "theirs.txt" });
    const context = await preparing;
    await writeFile(path.join(workspaceRoot, "theirs.txt"), "theirs\n");
    await writeFile(path.join(workspaceRoot, "own.txt"), "own\n");

    const touched: string[] = [];
    await finalizeShellGovernance({
      workspaceRoot,
      toolCall,
      context,
      output: "",
      onTouched: (p) => touched.push(p)
    });
    expect(touched).toEqual(["own.txt"]);
  });
});
