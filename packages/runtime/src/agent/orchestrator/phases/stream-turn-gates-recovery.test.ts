import { describe, expect, it, vi } from "vitest";
import { ToolSurfaceState } from "../host-tool-surface-state.js";
import type { ToolRequestSnapshot } from "../../turn/tool-call/tool-snapshot.js";
import { handleRepetitionCut } from "./stream-turn-gates-recovery.js";
import { handleMalformedToolJson } from "./stream-turn-malformed-json.js";
import type { StreamPhaseHost } from "./phase-hosts.js";
import type { OrchestratorHost, TurnContext } from "./types.js";
import { StreamAccumulator } from "../../dialect/stream-accumulator.js";
import { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import { SubmitCounterState } from "../host-submit-counters-state.js";
import { DialectLatchState } from "../host-dialect-state.js";
import type { Dialect } from "../../dialect/dialect-types.js";
import type {
  StreamTurnGateHelpers,
  StreamTurnGateMutableState
} from "./stream-turn-gates-shared.js";
import { RECOVERY_BUDGETS } from "../../turn/run/recovery-budgets.js";

const MALFORMED_TOOL_JSON_RETRY_LIMIT = RECOVERY_BUDGETS.malformedToolJson.limit;

function setup(allowed: boolean) {
  const host = {
    responseMode: "code",
    maxStreamRepetitionRetries: 3,
    submitCounters: new SubmitCounterState(),
    recordRecovery: vi.fn((event: { budgetKey: string }, limit: number) => ({
      ...event,
      attempt: 1,
      limit,
      allowed
    })),
    discardVisibleAssistantTurn: vi.fn(),
    loopGuard: { recordTurn: vi.fn() }
  };
  const tctx = {
    streamHandler: {
      isStreamCutForRepetition: () => true,
      getRepetitionCut: () => ({
        detector: "paragraph",
        channel: "reasoning",
        unit: "Let me plan the file."
      })
    }
  };
  const helpers = {
    setStreamRetryText: vi.fn(),
    setRecoveryControl: vi.fn(),
    reasoningContentForTurn: "x".repeat(900)
  };
  return {
    host,
    helpers,
    run: () =>
      handleRepetitionCut(
        host as unknown as OrchestratorHost & StreamPhaseHost,
        tctx as unknown as TurnContext,
        { toolCalls: [], content: "" } as unknown as StreamTurnGateMutableState,
        helpers as unknown as StreamTurnGateHelpers
      )
  };
}

describe("handleRepetitionCut", () => {
  it("arms the anti-repetition sampling row for the retried turn", () => {
    const { host, run } = setup(true);
    const outcome = run();
    expect(outcome).not.toBeNull();
    expect(host.submitCounters.repetitionRecoverySamplingPending).toBe(true);
  });

  it("charges the refundable window and an absolute ceiling, and traces the repeating text", () => {
    const { host, run } = setup(true);
    run();
    expect(host.recordRecovery).toHaveBeenCalledWith(
      expect.objectContaining({ budgetKey: "stream_repetition" }),
      3,
      { budgetKey: "stream_repetition:ceiling", limit: 6 }
    );
    expect(host.discardVisibleAssistantTurn).toHaveBeenCalledWith(
      {
        text: "Mokun stopped a repetitive response and is retrying this turn.",
        copy: { key: "discard.repetition_retry" }
      },
      expect.objectContaining({
        code: "stream_repetition",
        reasoningChars: 900,
        repetition: { detector: "paragraph", channel: "reasoning", unit: "Let me plan the file." }
      }),
      false
    );
  });

  it("arms a recovery mode that asks for a different step, not valid JSON", () => {
    for (const responseMode of ["code", "chat"]) {
      const { host, helpers, run } = setup(true);
      host.responseMode = responseMode;
      run();
      const mode = helpers.setRecoveryControl.mock.calls[0]?.[1] as Record<string, unknown>;
      expect(mode.kind).toBe("stream_retry");
      expect(mode.requiredNextAction).toBe("switch_tool_or_strategy");
      expect(JSON.stringify(mode)).not.toMatch(/valid_json|malformed|valid tool call/);
    }
  });

  it("banners once per submit even after a refund restarts the window", () => {
    const { host, run } = setup(true);
    run();
    run();
    expect(host.submitCounters.streamRepetitionStrikes).toBe(2);
    expect(host.discardVisibleAssistantTurn.mock.calls[1]?.[0]).toBeUndefined();
  });
});

describe("handleMalformedToolJson", () => {
  function run(
    content: string,
    rawCalls: Array<{ name: string; args: string }>,
    acc = new StreamAccumulator(),
    allowed = true,
    attempt = 1,
    snapshot: { toolSpecs: unknown[] } | undefined = undefined,
    dialect: Dialect | null = "qwen_xml"
  ) {
    const latch = new DialectLatchState();
    if (dialect !== null) latch.adoptInband(dialect);
    else {
      latch.adoptStructuredTools("");
      latch.forgetInstruction();
    }
    const toolSurface = new ToolSurfaceState();
    toolSurface.setActiveToolSnapshot(
      (snapshot ?? {
        toolSpecs: [{ type: "function", function: { name: "create_spreadsheet" } }]
      }) as unknown as ToolRequestSnapshot
    );
    const host = {
      responseMode: "chat",
      dialect: latch,
      toolSurface,
      submitCounters: new SubmitCounterState(),
      acc,
      recordRecovery: vi.fn((event: object, limit: number) => ({
        ...event,
        attempt: allowed ? attempt : limit + 1,
        limit,
        allowed
      })),
      history: { addMessage: vi.fn(), addSystemNoticeOnce: vi.fn(), getHistory: vi.fn(() => []) },
      transitionTurn: vi.fn(),
      emitTurnEndedToClient: vi.fn(),
      discardVisibleAssistantTurn: vi.fn(),
      loopGuard: { recordTurn: vi.fn() }
    };
    const tctx = {
      loopCtx: new LoopTurnContext(),
      runBlocked: false,
      selectedModel: "local/Qwen3.6-35B-A3B-Q8_0",
      toolSpecs: undefined,
      modelProfile: { preferStructuredToolCalls: true, supportsStructuredOutput: true }
    };
    if (rawCalls.length > 0)
      host.acc.toolCalls = rawCalls.map((call, i) => ({
        id: `c${i}`,
        type: "function" as const,
        function: { name: call.name, arguments: call.args }
      }));
    const helpers = { setStreamRetryText: vi.fn() };
    const outcome = handleMalformedToolJson(
      host as unknown as OrchestratorHost & StreamPhaseHost,
      tctx as unknown as TurnContext,
      { toolCalls: [], content } as unknown as StreamTurnGateMutableState,
      helpers as unknown as StreamTurnGateHelpers
    );
    return { outcome, host, helpers, tctx };
  }

  it("re-asks a broken call even when prose came with it, instead of delivering the prose", () => {
    // The 2026-10-05 shape: prose, then an in-band call cut inside a parameter.
    const acc = new StreamAccumulator();
    acc.append({
      choices: [
        {
          index: 0,
          delta: {
            content:
              'Ich erstelle jetzt das Dashboard.\n<tool_call>\n<function=create_spreadsheet>\n<parameter=sections>\n[{"type":"kpis"'
          }
        }
      ]
    });
    expect(acc.extractInbandToolCalls("qwen_xml")).toEqual([]);
    const { outcome, host, helpers } = run(acc.content, [], acc);
    expect(acc.content).toBe("Ich erstelle jetzt das Dashboard.");
    expect(outcome).not.toBeNull();
    expect(host.discardVisibleAssistantTurn).toHaveBeenCalledWith(
      {
        text: expect.stringContaining("create_spreadsheet") as unknown,
        copy: { key: "discard.malformed_retry", args: { tools: "create_spreadsheet" } }
      },
      {
        code: "malformed_tool_json",
        malformedCall: expect.stringContaining(
          '<function=create_spreadsheet>\n<parameter=sections>\n[{"type":"kpis"'
        ) as unknown
      },
      false
    );
    expect(helpers.setStreamRetryText).toHaveBeenCalledWith(
      "malformed-tool-json",
      expect.stringContaining("create_spreadsheet"),
      { oneShot: true }
    );
  });

  it("reads as a sentence and keeps the call for the trace when the call has no name", () => {
    const { host, helpers } = run("", [{ name: "", args: '{"query": "Kraftwerk Tour 1981"' }]);
    const hint = helpers.setStreamRetryText.mock.calls[0]![1] as string;
    expect(hint.startsWith("A tool call could not be parsed.")).toBe(true);
    expect(host.discardVisibleAssistantTurn).toHaveBeenCalledWith(
      {
        text: "Tool call was incomplete or malformed. Retrying.",
        copy: { key: "discard.malformed_retry" }
      },
      { code: "malformed_tool_json", malformedCall: '(no name) {"query": "Kraftwerk Tour 1981"' },
      false
    );
  });

  it("names the repeated parameter and the schema's array parameters, with no JSON advice", () => {
    const acc = new StreamAccumulator();
    acc.append({
      choices: [
        {
          index: 0,
          delta: {
            content:
              "<tool_call>\n<function=workspace_delete>\n<parameter=path>\nnotes/alt.md\n</parameter>\n<parameter=path>\nnotes/entwurf.md\n</parameter>\n</function>\n</tool_call>"
          }
        }
      ]
    });
    const parameters = {
      type: "object",
      properties: {
        path: { type: "string" },
        paths: { type: "array", items: { type: "string" } },
        fields: { type: "array", items: { type: "string" } }
      }
    };
    acc.inbandTools = [{ name: "workspace_delete", parameters }];
    expect(acc.extractInbandToolCalls("qwen_xml")).toEqual([]);
    const { helpers } = run("", [], acc, true, 1, {
      toolSpecs: [{ type: "function", function: { name: "workspace_delete", parameters } }]
    });
    const text = helpers.setStreamRetryText.mock.calls[0]![1] as string;
    expect(text).toContain("workspace_delete");
    expect(text).toContain("`path`");
    expect(text).toContain("`paths`");
    expect(text).not.toContain("`fields`");
    expect(text).toContain("separate call blocks");
    expect(text).not.toMatch(/JSON|comma|quotes/);
  });

  it("keeps the JSON advice for a native call without a defect", () => {
    const { helpers } = run(
      "",
      [{ name: "create_spreadsheet", args: '{"sections":[' }],
      new StreamAccumulator(),
      true,
      1,
      undefined,
      null
    );
    expect(helpers.setStreamRetryText.mock.calls[0]![1]).toContain("Ensure valid JSON");
  });

  it("escalates to structured tool output while the in-band dialect carries the tools", () => {
    const broken = [{ name: "create_spreadsheet", args: '{"sections":[{"type":"kpis"' }];
    const first = run("", broken, new StreamAccumulator(), true, 1);
    expect(first.host.dialect.structuredToolFallbackActive).toBe(false);
    const second = run("", broken, new StreamAccumulator(), true, 2);
    expect(second.host.dialect.structuredToolFallbackActive).toBe(true);
    expect(second.host.dialect.structuredToolModeInstructionKey).toBe("create_spreadsheet");
    expect(second.host.history.addSystemNoticeOnce).toHaveBeenCalledWith(
      expect.stringContaining("create_spreadsheet")
    );
  });

  it("keeps an answer whose only tool-call trace is an empty native delta", () => {
    const { outcome } = run("Hier ist die Antwort.", [{ name: "", args: "" }]);
    expect(outcome).toBeNull();
  });

  it("keeps an answer beside a valid call consumed upstream", () => {
    const { outcome } = run("Everything is wired up.", [
      { name: "workspace_read", args: '{"path":"src/a.ts"}' }
    ]);
    expect(outcome).toBeNull();
  });

  it("spends a finite submit budget and ends as a blocked soft-stop once it is spent", () => {
    const broken = [{ name: "create_spreadsheet", args: '{"sections":[{"type":"kpis"' }];
    const first = run("", broken);
    expect(first.host.recordRecovery).toHaveBeenCalledWith(
      expect.objectContaining({ causeCode: "malformed_tool_json", scope: "submit" }),
      MALFORMED_TOOL_JSON_RETRY_LIMIT
    );
    expect(Number.isFinite(MALFORMED_TOOL_JSON_RETRY_LIMIT)).toBe(true);
    expect(MALFORMED_TOOL_JSON_RETRY_LIMIT).toBeLessThanOrEqual(10);

    const spent = run("", broken, new StreamAccumulator(), false);
    expect(spent.outcome?.kind).toBe("complete");
    expect(spent.tctx.runBlocked).toBe(true);
    expect(spent.host.transitionTurn).toHaveBeenCalledWith("blocked", "stream_recovery_exhausted");
  });
});
