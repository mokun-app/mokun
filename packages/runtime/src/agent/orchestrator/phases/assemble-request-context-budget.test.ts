import { describe, expect, it } from "vitest";

import { resolveModelRuntimeProfile } from "../../../models/model-runtime-profile.js";
import { renderTransportMeasurement } from "./assemble-request-context-budget.js";
import {
  type AssembleContextBudgetHost,
  type AssembleContextBudgetInput
} from "./context-budget-compaction.js";

const MODEL = "gpt-5";

const input = (sessionTemplateThinking: boolean): AssembleContextBudgetInput => ({
  role: "main",
  historyMessages: [],
  toolSpecs: undefined,
  modelProfile: resolveModelRuntimeProfile(MODEL),
  selectedModel: MODEL,
  effectiveThinking: sessionTemplateThinking,
  sessionTemplateThinking,
  researchOnlyTurn: false,
  modelFamilyTailHint: undefined,
  applyModelFamilySystemHint: (messages) => messages
});

const hostOf = (thinkingDemotedThisSubmit: boolean) =>
  ({
    reasoningEffort: "high",
    submitInput: { thinkingDemotedThisSubmit, reasoningDisableEffort: undefined }
  }) as unknown as AssembleContextBudgetHost;

const measure = (host: AssembleContextBudgetHost, thinking: boolean) =>
  JSON.stringify(
    renderTransportMeasurement(
      host,
      input(thinking),
      { provider: "openai", baseUrl: "https://api.openai.com/v1" },
      [{ role: "user", content: "hi" }],
      256
    )
  );

describe("renderTransportMeasurement", () => {
  it("measures the session effort the wire carries, not the raw host setting", () => {
    const demoted = measure(hostOf(true), true);
    expect(demoted).not.toContain("reasoning_effort");
    expect(measure(hostOf(false), false)).not.toContain("reasoning_effort");
    expect(measure(hostOf(false), true)).toContain("high");
  });
});
