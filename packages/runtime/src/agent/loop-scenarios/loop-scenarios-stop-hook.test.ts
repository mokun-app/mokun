import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { AgentOrchestrator } from "../orchestrator/orchestrator.js";
import { isHarnessStopText } from "../../display-catalog/harness-stop.js";
import { makeTempDir } from "@mokun/core/test-support";
import { ScriptedGateway } from "./scripted-gateway.js";
import { RECOVERY_BUDGETS } from "../turn/run/recovery-budgets.js";

const STOP_HOOK_RETRY_LIMIT = RECOVERY_BUDGETS.stopHook.limit;

const ANSWER =
  "Implemented the parser changes and updated the call sites so the new token stream flows through " +
  "the lexer, the parser and the printer without any intermediate copies being made along the way.";

function orchestrator(
  gateway: ScriptedGateway,
  workspaceRoot: string,
  runStopHook: unknown,
  tools: unknown[] = []
) {
  return new AgentOrchestrator({
    systemPrompt: "system",
    maxTurns: 10,
    gateway,
    workspaceRoot,
    modelForRole: async (role: string) => ({
      role,
      modelId: "gpt-oss-120b",
      source: "default" as const
    }),
    responseMode: "code" as const,
    enable_thinking: false,
    finalQaGateMode: "off" as const,
    tools,
    runStopHook
  } as never);
}

describe("Stop hook completion gate", () => {
  it("a blocking Stop hook sends the reason to the model and the loop continues", async () => {
    const workspaceRoot = await makeTempDir("mokun-stophook-");
    const gateway = new ScriptedGateway([
      { content: ANSWER },
      { content: `${ANSWER} Tests pass.` }
    ]);
    let calls = 0;
    const answer = await orchestrator(gateway, workspaceRoot, async () => {
      calls++;
      return calls === 1
        ? { blocked: true, reason: "npm test failed: 2 failing" }
        : { blocked: false };
    }).execute("Implement the parser change", undefined, "main");

    expect(calls).toBe(2);
    expect(gateway.requests).toHaveLength(2);
    const retryRequest = gateway.requests[1]!.messages.map((m) => String(m.content ?? "")).join(
      "\n"
    );
    expect(retryRequest).toContain("npm test failed: 2 failing");
    expect(isHarnessStopText(String(answer ?? ""))).toBe(false);
  });

  it("the hook's reason stays in history after the one-shot recovery turn", async () => {
    const workspaceRoot = await makeTempDir("mokun-stophook-hist-");
    const gateway = new ScriptedGateway([
      { content: ANSWER },
      { toolCalls: [{ name: "lookup", arguments: { q: "tests" }, id: "call_1" }] },
      { content: `${ANSWER} Tests pass.` }
    ]);
    let calls = 0;
    await orchestrator(
      gateway,
      workspaceRoot,
      async () => {
        calls++;
        return calls === 1
          ? { blocked: true, reason: "npm test failed: 2 failing" }
          : { blocked: false };
      },
      [{ name: "lookup", description: "lookup", execute: async () => "2 failing" }]
    ).execute("Implement the parser change", undefined, "main");

    expect(gateway.requests).toHaveLength(3);
    // Turn 3 is past the one-shot recovery control (which only points at the
    // notice): the reason itself is in history exactly once.
    const notices = gateway.requests[2]!.messages.filter((m) =>
      String(m.content ?? "").includes("npm test failed: 2 failing")
    );
    expect(notices).toHaveLength(1);
    expect(String(notices[0]!.content)).toContain("npm test failed: 2 failing");
  });

  it("an always-blocking Stop hook ends as a harness stop after the budget", async () => {
    const workspaceRoot = await makeTempDir("mokun-stophook-x-");
    const gateway = new ScriptedGateway(
      Array.from({ length: STOP_HOOK_RETRY_LIMIT + 1 }, () => ({ content: ANSWER }))
    );
    let calls = 0;
    await orchestrator(gateway, workspaceRoot, async () => {
      calls++;
      return { blocked: true, reason: "lint failed" };
    }).execute("Implement the parser change", undefined, "main");
    expect(calls).toBe(STOP_HOOK_RETRY_LIMIT + 1);
    expect(gateway.turnsServed).toBe(STOP_HOOK_RETRY_LIMIT + 1);
  });

  it("a hook that throws fails open", async () => {
    const workspaceRoot = await makeTempDir("mokun-stophook-err-");
    const gateway = new ScriptedGateway([{ content: ANSWER }]);
    await orchestrator(gateway, workspaceRoot, async () => {
      throw new Error("hook binary missing");
    }).execute("Implement the parser change", undefined, "main");
    expect(gateway.turnsServed).toBe(1);
  });

  it.each([true, false])(
    "a Stop pressed while the completion gates run never settles as Done (hook configured: %s)",
    async (withHook) => {
      const workspaceRoot = await makeTempDir("mokun-stophook-cancel-");
      const gateway = new ScriptedGateway([
        {
          toolCalls: [
            { name: "workspace_create", arguments: { path: "src/a.ts", content: "export {};\n" } }
          ]
        },
        { content: ANSWER }
      ]);
      const events: Array<{ type: string; to?: string; reason?: string; outcome?: string }> = [];
      const ref: { current?: AgentOrchestrator } = {};
      const traceRecorder = {
        record: (event: { type: string; to?: string; reason?: string }) => {
          events.push(event);
          if (event.type === "state_transition" && event.reason === "qa_gate")
            ref.current?.cancel();
        },
        noteModelToolCall: () => {},
        flush: async () => {}
      };
      let hookCalls = 0;
      ref.current = new AgentOrchestrator({
        systemPrompt: "system",
        maxTurns: 10,
        gateway,
        workspaceRoot,
        modelForRole: async (role: string) => ({
          role,
          modelId: "gpt-oss-120b",
          source: "default" as const
        }),
        responseMode: "code" as const,
        enable_thinking: false,
        finalQaGateMode: "proportional" as const,
        traceRecorder,
        tools: [
          {
            name: "workspace_create",
            description: "create file",
            execute: async (raw: string) => {
              const args = JSON.parse(raw) as { path: string; content: string };
              await mkdir(path.join(workspaceRoot, "src"), { recursive: true });
              await writeFile(path.join(workspaceRoot, args.path), args.content, "utf8");
              return JSON.stringify({ success: true, path: args.path });
            }
          }
        ],
        ...(withHook
          ? {
              runStopHook: async () => {
                hookCalls++;
                return { blocked: false };
              }
            }
          : {})
      } as never);

      await ref.current.execute("Create src/a.ts", undefined, "main");

      expect(events.some((e) => e.reason === "qa_gate")).toBe(true);
      expect(hookCalls).toBe(0);
      expect(events.find((e) => e.type === "run_finish")?.outcome).toBe("cancelled");
      expect(events.some((e) => e.reason === "verification_evidence:gates_ran")).toBe(false);
    }
  );
});
