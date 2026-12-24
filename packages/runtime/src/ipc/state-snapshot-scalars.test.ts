import { describe, expect, it } from "vitest";
import type { AgentState } from "../agent/store/agent-store-types.js";
import type { LocalEngineStatus } from "../local-engine/local-library-types.js";
import { generationOutcomeScalars } from "./state-snapshot-scalars.js";

const MODEL = "acme/Finch-4B-GGUF:Q4_K_M";

function phaseOf(state: Partial<AgentState>, engine?: Partial<LocalEngineStatus>): string {
  return generationOutcomeScalars(
    {
      activeProvider: "mokun",
      activeModel: MODEL,
      generationPhase: "working",
      ...state
    } as AgentState,
    engine && {
      phase: "off",
      model: MODEL,
      downloads: [],
      account: { state: "signed-out" },
      ...engine
    }
  ).generationPhase;
}

describe("the phase clients see", () => {
  it("says that the chat's own model is loading, or still taken by another chat", () => {
    expect(phaseOf({}, { phase: "loading" })).toBe("loading_model");
    expect(phaseOf({ generationPhase: "waiting_provider" }, { phase: "loading" })).toBe(
      "loading_model"
    );
    expect(phaseOf({}, { phase: "waiting" })).toBe("waiting_for_model");
    expect(phaseOf({}, { phase: "ready" })).toBe("working");
  });

  it("leaves a chat alone that does not wait for it", () => {
    const loading = { phase: "loading" } as const;
    expect(phaseOf({ activeModel: "acme/Heron-30B-GGUF:Q6_K" }, loading)).toBe("working");
    expect(phaseOf({ activeProvider: "lmstudio" }, loading)).toBe("working");
    expect(phaseOf({ generationPhase: "idle" }, loading)).toBe("idle");
    expect(phaseOf({ generationPhase: "awaiting_permission" }, loading)).toBe(
      "awaiting_permission"
    );
    expect(phaseOf({})).toBe("working");
  });
});
