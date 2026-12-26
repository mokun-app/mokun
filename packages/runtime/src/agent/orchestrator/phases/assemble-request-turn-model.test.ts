import { afterEach, describe, expect, it } from "vitest";
import type { ModelRuntimeProfile } from "../../../models/model-runtime-profile.js";
import {
  recordStructuredEnvelopeLeak,
  resetWireSupportEvidence
} from "../../../provider/wire-support-evidence.js";
import { SubmitCounterState } from "../host-submit-counters-state.js";
import { ToolSurfaceState } from "../host-tool-surface-state.js";
import type { ToolRequestSnapshot } from "../../turn/tool-call/tool-snapshot.js";
import { resolveTurnSampling, resolveTurnThinking } from "./assemble-request-turn-model.js";
import { SubmitInputState } from "../host-submit-input-state.js";

const PROFILE = {
  sampling: {
    thinking: { temperature: 1 },
    thinkingPrecise: { temperature: 0.6 },
    nonThinking: { temperature: 0.7 }
  }
} as unknown as ModelRuntimeProfile;

function host(offered: number, responseMode: "chat" | "code" = "chat") {
  const toolSurface = new ToolSurfaceState();
  toolSurface.setActiveToolSnapshot({
    toolSpecs: Array.from({ length: offered }, (_, i) => ({
      type: "function" as const,
      function: { name: `tool_${i}` }
    }))
  } as unknown as ToolRequestSnapshot);
  return {
    responseMode,
    submitCounters: new SubmitCounterState(),
    toolSurface
  } as unknown as Parameters<typeof resolveTurnSampling>[0];
}

describe("resolveTurnSampling", () => {
  const surface = { structuredToolModeThisTurn: false };

  it("uses the precise row whenever tools are offered, whichever transport carries them", () => {
    const turn = resolveTurnSampling(host(2), PROFILE, true, surface);
    expect(turn.samplingTurnKind).toBe("precise");
    expect(turn.samplingParams).toEqual({ temperature: 0.6 });
  });

  it("uses the general row for a chat turn without tools", () => {
    expect(resolveTurnSampling(host(0), PROFILE, true, surface).samplingTurnKind).toBe("general");
  });
});

describe("resolveTurnThinking in structured tool mode", () => {
  const MODEL = "qwen3.6-35b-a3b";
  const THINKS = { reasoningMode: "thinking" } as const;
  const IDENTITY = { endpointUrl: "http://127.0.0.1:8080/v1", provider: "custom" };

  afterEach(() => resetWireSupportEvidence());

  function thinkingHost(over: { enableThinking?: boolean; demoted?: boolean } = {}) {
    const toolSurface = new ToolSurfaceState();
    toolSurface.noteServingIdentity(IDENTITY as never);
    const submitInput = new SubmitInputState();
    submitInput.setThinkingDemoted(over.demoted ?? false);
    return {
      enableThinking: over.enableThinking ?? true,
      submitInput,
      responseMode: "chat",
      reasoningEffort: undefined,
      toolSurface
    } as unknown as Parameters<typeof resolveTurnThinking>[0];
  }

  it("keeps the session's thinking and writes no flip hint", () => {
    const turn = resolveTurnThinking(thinkingHost(), MODEL, THINKS, true, true);
    expect(turn.effectiveThinking).toBe(true);
    expect(turn.modelFamilyTailHint).toBeUndefined();
    expect(
      resolveTurnSampling(host(2), PROFILE, turn.effectiveThinking, {
        structuredToolModeThisTurn: true
      })
    ).toMatchObject({ samplingTurnKind: "precise", samplingParams: { temperature: 0.6 } });
  });

  it("stays without thinking when the session has it off", () => {
    const turn = resolveTurnThinking(
      thinkingHost({ enableThinking: false }),
      MODEL,
      THINKS,
      true,
      false
    );
    expect(turn.effectiveThinking).toBe(false);
    expect(turn.modelFamilyTailHint).toBeUndefined();
  });

  it("drops thinking on structured turns of a serving identity that leaked it into the envelope", () => {
    recordStructuredEnvelopeLeak(MODEL, IDENTITY);
    const structured = resolveTurnThinking(thinkingHost(), MODEL, THINKS, true, true);
    expect(structured.effectiveThinking).toBe(false);
    // A native-tool turn on the same server is not constrained and keeps thinking.
    expect(resolveTurnThinking(thinkingHost(), MODEL, THINKS, false, true).effectiveThinking).toBe(
      true
    );
  });

  it("does not carry one server's evidence to another", () => {
    recordStructuredEnvelopeLeak(MODEL, { ...IDENTITY, endpointUrl: "http://127.0.0.1:9090/v1" });
    expect(resolveTurnThinking(thinkingHost(), MODEL, THINKS, true, true).effectiveThinking).toBe(
      true
    );
  });

  it("takes the serving profile's verdict, not the catalog row of the model id", () => {
    const profile = { reasoningMode: "non-thinking" } as const;
    const turn = resolveTurnThinking(thinkingHost(), MODEL, profile, false, true);
    expect(turn.effectiveThinking).toBe(false);
  });
});
