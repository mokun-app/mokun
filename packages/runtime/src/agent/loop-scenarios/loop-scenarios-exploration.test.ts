/**
 * Exploration-exhaustion scenario — reproduces a real stuck session (German
 * "directory dropdown" task) where the model kept issuing workspace_read after
 * the explore budget was spent, was blocked turn after turn, and never pivoted.
 *
 * Asserts the fixed loop invariants at composition level (docs §15.5
 * gap-closure, review feedback 2026-08-04): reads receive recovery guidance
 * after the budget, but steer-only governors do not turn that guidance into a
 * hard wall, and the run still terminates honestly.
 */
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { AgentOrchestrator } from "../orchestrator/orchestrator.js";
import { createLoopRecorder, ScriptedGateway } from "./scripted-gateway.js";
import { makeTempDir } from "@mokun/core/test-support";

const READS = 8;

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

function baseConfig(overrides: Record<string, unknown>) {
  return {
    systemPrompt: "system",
    maxTurns: 20,
    modelForRole: async (role: string) => ({
      role,
      modelId: "main-model",
      source: "default" as const
    }),
    responseMode: "code" as const,
    enable_thinking: false,
    ...overrides
  };
}

describe("loop scenarios — exploration exhaustion (PR 5 gap-closure)", () => {
  it("bounded reads after the explore budget, no guard flicker, honest end", async () => {
    const workspaceRoot = await tempWorkspace("mokun-explore-");
    await mkdir(path.join(workspaceRoot, "src"), { recursive: true });
    await writeFile(
      path.join(workspaceRoot, "src", "a.ts"),
      "export const state: Record<string, number> = {};\n",
      "utf8"
    );

    const recorder = createLoopRecorder();
    const executedReads: string[] = [];

    // Distinct args per turn: identical calls would trip the repetition guard,
    // which is a different mechanism than the explored budget. The real session
    // read distinct regions, so this reproduces the explore-budget loop.
    const readTurns = Array.from({ length: READS }, (_, i) => ({
      toolCalls: [
        { name: "workspace_read", arguments: { path: "src/a.ts", offset: i * 10, limit: 20 } }
      ]
    }));
    const gateway = new ScriptedGateway([
      ...readTurns,
      { content: "Ich fasse zusammen: das Dropdown wird nur beim Tab-Wechsel befüllt." }
    ]);

    const orchestrator = new AgentOrchestrator(
      baseConfig({
        gateway,
        workspaceRoot,
        traceRecorder: recorder.traceRecorder,
        finalQaGateMode: "off",
        tools: [
          {
            name: "workspace_read",
            description: "read a file",
            execute: async (raw: string) => {
              const args = JSON.parse(raw) as { path: string };
              executedReads.push(args.path);
              return "→ Read src/a.ts (lines 1-1 of 1, 0.1KB)\n1: export const state: Record<string, number> = {};";
            }
          }
        ]
      }) as never
    );
    recorder.attach(orchestrator.eventEmitter);

    const output = await orchestrator.execute(
      "Das Directory dropdown lässt sich nicht benutzen, bitte fixe das.",
      undefined,
      "main"
    );

    const history = JSON.stringify(orchestrator.getHistory());
    // Count hard blocks. Explore exhaustion is steer-only after the governor
    // consolidation, so reads remain legal while the recovery mode is served.
    const blockCount = (history.match(/\[BLOCKED: workspace_read\./g) ?? []).length;

    // 1. All scripted reads execute: the steer informs the model without
    // starving it of a legal move.
    expect(executedReads).toHaveLength(READS);

    // 2. The guard never hard-blocked a read after the governor demotion.
    expect(blockCount).toBe(0);

    // 3. Honest end: the blocked loop does not surface as an error or a halt.
    const runFinish = recorder.events.find((e) => e.source === "trace" && e.type === "run_finish");
    expect(runFinish?.outcome).toBe("completed");
    expect(output).toContain("zusammen");
  }, 30_000);
});
