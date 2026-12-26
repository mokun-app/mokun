/**
 * Loop scenario: the provider refuses the model's own output mid-stream.
 *
 * 2026-10-05 eval: a server that parses Qwen tool-call XML raised
 * `invalid_model_output` ("model repeated tool parameter ops in a call of
 * edit_document") after the call header had streamed. That ended 3 of 207
 * runs as a hard run error. The loop now discards the partial turn, never runs
 * the part of the call that streamed, and re-asks the model on the
 * malformed-call budget. A spent budget is a blocked soft-stop, not a throw.
 *
 * Assertions are event sequences and end state — never answer transcripts.
 */
import { afterEach, describe, expect, it } from "vitest";

import { AgentOrchestrator } from "../orchestrator/orchestrator.js";
import { ProviderStreamError } from "../../provider/openai-error-mapping.js";
import { resetWireSupportEvidence } from "../../provider/wire-support-evidence.js";
import {
  createLoopRecorder,
  ScriptedGateway,
  toolCallChunk,
  type ScriptedTurn
} from "./scripted-gateway.js";
import { makeTempDir } from "@mokun/core/test-support";

afterEach(() => {
  resetWireSupportEvidence();
});

const EDIT_DOCUMENT_SCHEMA = {
  type: "object",
  properties: {
    ops: {
      type: "array",
      items: {
        type: "object",
        properties: {
          op: { type: "string" },
          path: { type: "string" },
          find: { type: "string" },
          replace: { type: "string" }
        }
      }
    }
  },
  required: ["ops"]
};

const VALID_OPS = {
  ops: [{ op: "replace_text", path: "Vertrag.docx", find: "31.12.2027", replace: "31.12.2028" }]
};

function rejectedTurn(partialArguments: string): ScriptedTurn {
  return {
    chunks: [
      toolCallChunk({ id: "call_partial", name: "edit_document", arguments: partialArguments })
    ],
    failWith: new ProviderStreamError(
      "model repeated tool parameter ops in a call of edit_document",
      {
        code: "invalid_model_output",
        type: "server_error"
      }
    )
  };
}

async function runScenario(script: ScriptedTurn[]) {
  const workspaceRoot = await makeTempDir("mokun-sc-rejected-output-");
  const recorder = createLoopRecorder();
  const executed: string[] = [];
  const gateway = new ScriptedGateway(script);
  const orchestrator = new AgentOrchestrator({
    systemPrompt: "system",
    maxTurns: 20,
    modelForRole: async (role: string) => ({
      role,
      modelId: "local/Qwen3.6-35B-A3B-Q8_0",
      source: "default" as const
    }),
    responseMode: "code" as const,
    enable_thinking: false,
    finalQaGateMode: "off" as const,
    gateway,
    workspaceRoot,
    traceRecorder: recorder.traceRecorder,
    tools: [
      {
        name: "edit_document",
        description: "Edit a document with ops.",
        parameters: EDIT_DOCUMENT_SCHEMA,
        execute: async (raw: string) => {
          executed.push(raw);
          return JSON.stringify({ success: true });
        }
      }
    ]
  } as never);
  recorder.attach(orchestrator.eventEmitter);
  await orchestrator.execute(
    "Ändere in Vertrag.docx die Laufzeit auf den 31.12.2028.",
    undefined,
    "main"
  );
  return { gateway, recorder, executed, orchestrator };
}

function recoveries(recorder: ReturnType<typeof createLoopRecorder>) {
  return recorder
    .ofSource("trace")
    .filter((e) => e.type === "recovery")
    .map(
      (e) => e.event as { budgetKey: string; causeCode: string; allowed: boolean; limit: number }
    );
}

describe("loop scenario — provider refuses the model's output", () => {
  it("discards the partial call, re-asks once in structured form, and the run completes", async () => {
    const { gateway, recorder, executed } = await runScenario([
      rejectedTurn(
        '{"ops":[{"op":"replace_text","path":"Vertrag.docx","find":"31.12.2027","replace":"31.12.2028"}]'
      ),
      { toolCalls: [{ name: "edit_document", arguments: VALID_OPS }] },
      { content: "Die Laufzeit ist jetzt 31.12.2028." }
    ]);

    // The partial call never ran; only the re-asked, complete call did.
    expect(executed.map((raw) => JSON.parse(raw))).toEqual([VALID_OPS]);
    expect(recoveries(recorder)).toEqual([
      expect.objectContaining({
        budgetKey: "malformed_tool_json",
        causeCode: "provider_rejected_model_output",
        allowed: true,
        limit: 4
      })
    ]);
    const trace = recorder.ofSource("trace");
    expect(trace.some((e) => e.type === "turn_discarded" && e.code === "malformed_tool_json")).toBe(
      true
    );
    expect(trace.some((e) => e.type === "run_finish" && e.outcome === "failed")).toBe(false);

    // The retry tells the model, as a structured RecoveryMode, what happened —
    // naming only the tool it called. The rejection alone keeps native tools.
    const retry = gateway.requests[1]!;
    const served = JSON.stringify(retry.messages);
    expect(served).toContain(
      "The provider rejected your last tool call (edit_document) as invalid output before it ran."
    );
    expect(served).toContain(
      "Provider diagnosis: model repeated tool parameter ops in a call of edit_document"
    );
    expect(served).toContain("writing the same parameter twice in one call");
    expect(retry.tools).toBeDefined();
  }, 30_000);

  it("takes the text transport only on mangled-key evidence in the partial arguments", async () => {
    const { gateway } = await runScenario([
      // A declared key fused with junk (`"op: slide"`): an order-enforcing tool grammar.
      rejectedTurn(
        '{"ops":[{"op":"replace_text","op: slide":2,"path":"strategie.pptx","replace":"Marktanalyse 2027"}]'
      ),
      {
        content:
          '<tool_call>\n<function=edit_document>\n<parameter=ops>\n[{"op":"replace_text","path":"Vertrag.docx","find":"31.12.2027","replace":"31.12.2028"}]\n</parameter>\n</function>\n</tool_call>'
      },
      { content: "Erledigt." }
    ]);
    expect(gateway.requests[0]!.tools).toBeDefined();
    expect(gateway.requests[1]!.tools).toBeUndefined();
  }, 30_000);

  it("shares one budget with client-detected malformed tool JSON", async () => {
    const partial = '{"ops":[{"op":"replace_text"}]';
    const { recorder } = await runScenario([
      rejectedTurn(partial),
      { toolCalls: [{ name: "edit_document", arguments: "@@@ not json @@@" }] },
      rejectedTurn(partial),
      rejectedTurn(partial),
      rejectedTurn(partial)
    ]);
    const events = recoveries(recorder);
    expect(events.map((event) => [event.causeCode, event.allowed])).toEqual([
      ["provider_rejected_model_output", true],
      ["malformed_tool_json", true],
      ["provider_rejected_model_output", true],
      ["provider_rejected_model_output", true],
      ["provider_rejected_model_output", false]
    ]);
    expect(new Set(events.map((event) => event.budgetKey))).toEqual(
      new Set(["malformed_tool_json"])
    );
  }, 30_000);

  it("ends a spent budget as a blocked soft-stop, never a run error", async () => {
    const partial = '{"ops":[{"op":"replace_text"}]';
    const { recorder, executed } = await runScenario([
      rejectedTurn(partial),
      rejectedTurn(partial),
      rejectedTurn(partial),
      rejectedTurn(partial),
      rejectedTurn(partial)
    ]);
    expect(executed).toEqual([]);
    const events = recoveries(recorder);
    expect(events.map((event) => event.allowed)).toEqual([true, true, true, true, false]);
    const finish = recorder.ofSource("trace").filter((e) => e.type === "run_finish");
    expect(finish.map((e) => e.outcome)).toEqual(["blocked"]);
  }, 30_000);
});
