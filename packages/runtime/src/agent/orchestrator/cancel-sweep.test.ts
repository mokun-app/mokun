import { rm } from "node:fs/promises";

import { afterEach, describe, expect, it } from "vitest";

import { AgentOrchestrator } from "../orchestrator.js";
import { getShellManager } from "../../tools/definitions/handlers/shell/shell-task-manager.js";
import { makeTempDir } from "@mokun/core/test-support";

const tmpDirs: string[] = [];

afterEach(async () => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

async function tempWorkspace(prefix: string): Promise<string> {
  const dir = await makeTempDir(prefix);
  tmpDirs.push(dir);
  return dir;
}

describe("orchestrator cancel sweep", () => {
  it("kills the commands the run waits on but keeps background handles and the user's inspector terminal", async () => {
    const workspaceRoot = await tempWorkspace("mokun-cancel-sweep-");
    const orchestrator = new AgentOrchestrator({
      gateway: { async *streamChatCompletion() {} } as never,
      systemPrompt: "system",
      workspaceRoot,
      modelForRole: async (role: string) => ({
        role,
        modelId: "test-model",
        source: "default" as const
      }),
      responseMode: "code",
      enable_thinking: false,
      finalQaGateMode: "off",
      tools: []
    } as never);
    orchestrator.run.holdAbort(new AbortController());

    const manager = getShellManager(workspaceRoot);
    const owner = { orchestrator, submit: {} };
    const task = manager.start("sleep 30", 60_000, { origin: "exec", owner });
    // A dev server from an earlier submit: a new message cancels the run
    // through the same path and must not take it down.
    const server = manager.start("sleep 30", 60_000, { owner: { orchestrator, submit: {} } });
    const inspector = manager.start("sleep 30", 60_000, { origin: "inspector" });
    expect(task.status).toBe("running");

    try {
      orchestrator.cancel();
      await new Promise((resolve) => setTimeout(resolve, 1500));

      expect(orchestrator.submitCounters.cancelledShellTaskCount).toBe(1);
      expect(manager.get(task.id)?.status).toBe("killed");
      expect(manager.get(server.id)?.status).toBe("running");
      expect(manager.get(inspector.id)?.status).toBe("running");
    } finally {
      manager.kill(server.id);
      manager.kill(inspector.id);
    }
  });
});
