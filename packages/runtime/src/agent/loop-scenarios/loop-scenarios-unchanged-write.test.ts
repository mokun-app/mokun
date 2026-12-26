/**
 * Unchanged-write scenario — reproduces the live eval of 2026-10-05: a local
 * model re-sent the same `create_spreadsheet` patch ten times. Every call
 * re-rendered the workbook (new bytes, same content), every write notched the
 * repetition rings, and nothing stopped it until the turn cap.
 *
 * With the shared `unchanged` write result, a write that changed nothing is no
 * workspace mutation, so the EXISTING repeat guard sees the repeat — no new
 * guard, no new recovery voice.
 */
import { rm } from "node:fs/promises";
import { afterEach, describe, expect, it } from "vitest";

import { AgentOrchestrator } from "../orchestrator/orchestrator.js";
import { createLoopRecorder, ScriptedGateway } from "./scripted-gateway.js";
import { makeTempDir } from "@mokun/core/test-support";

const PATH = "artifacts/documents/budget.xlsx";
const PATCH_ARGS = {
  path: "documents/budget.xlsx",
  mode: "patch",
  patch: [{ index: 0, sheet: { name: "Q1", columns: ["Monat", "Betrag"], rows: [["Jan", 100]] } }]
};

const tmpDirs: string[] = [];

afterEach(async () => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

async function runScenario(changesEveryTime: boolean) {
  const workspaceRoot = await makeTempDir("mokun-unchanged-write-");
  tmpDirs.push(workspaceRoot);
  const recorder = createLoopRecorder();
  let executed = 0;

  const gateway = new ScriptedGateway([
    { toolCalls: [{ name: "create_spreadsheet", arguments: PATCH_ARGS }] },
    { toolCalls: [{ name: "create_spreadsheet", arguments: PATCH_ARGS }] },
    { toolCalls: [{ name: "create_spreadsheet", arguments: PATCH_ARGS }] },
    { content: "Die Tabelle ist fertig: artifacts/documents/budget.xlsx." }
  ]);

  const orchestrator = new AgentOrchestrator({
    systemPrompt: "system",
    maxTurns: 12,
    modelForRole: async (role: string) => ({
      role,
      modelId: "main-model",
      source: "default" as const
    }),
    responseMode: "code" as const,
    enable_thinking: false,
    finalQaGateMode: "off",
    gateway,
    workspaceRoot,
    traceRecorder: recorder.traceRecorder,
    tools: [
      {
        name: "create_spreadsheet",
        description: "create or patch an xlsx workbook",
        execute: async () => {
          executed += 1;
          const unchanged = executed > 1 && !changesEveryTime;
          return JSON.stringify({
            success: true,
            path: PATH,
            writtenPaths: [PATH],
            format: "xlsx",
            mode: "patch",
            status: "ok",
            ...(unchanged ? { unchanged: true } : {}),
            message: unchanged
              ? `Nothing changed: ${PATH} already holds exactly this content.`
              : `Created XLSX (1 sheet(s), 1 row(s)) at ${PATH}.`
          });
        }
      }
    ]
  } as never);
  recorder.attach(orchestrator.eventEmitter);

  const output = await orchestrator.execute("Aktualisiere die Budget-Tabelle.", undefined, "main");
  const history = JSON.stringify(orchestrator.getHistory());
  return { executed, output, history, recorder };
}

describe("loop scenarios — identical deliverable writes that change nothing", () => {
  it("the existing repeat guard stops the repeat once the writes stop changing anything", async () => {
    const { executed, output, history, recorder } = await runScenario(false);

    // Call 1 wrote real content; call 2 changed nothing; call 3 is the second
    // identical call in a row since the last real change — not run.
    expect(executed).toBe(2);
    expect(history).toContain("status=not_run code=repeated_call count=2");
    const runFinish = recorder.events.find((e) => e.source === "trace" && e.type === "run_finish");
    expect(runFinish?.outcome).toBe("completed");
    expect(output).toContain("fertig");
  }, 30_000);

  it("identical calls that DO change the file keep running (a write is not a repeat)", async () => {
    const { executed, history } = await runScenario(true);
    expect(executed).toBe(3);
    expect(history).not.toContain("status=not_run code=repeated_call");
  }, 30_000);
});
