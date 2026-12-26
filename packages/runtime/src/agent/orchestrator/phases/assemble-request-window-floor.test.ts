import { afterEach, describe, expect, it } from "vitest";

import { ContextWindowTooSmallError } from "../../../provider/openai-error-mapping.js";
import type { ProviderMessage } from "../../../provider/openai-compatible-gateway.js";
import { resolveModelRuntimeProfile } from "../../../models/model-runtime-profile.js";
import {
  recordProviderContextLimit,
  resetLearnedProviderContextLimit
} from "../../turn/history/prompt-compaction-policy.js";
import { resolvePromptBudgetForFixedRequest } from "./assemble-request-window-floor.js";
import type { AssembleContextBudgetInput } from "./context-budget-compaction.js";

const MODEL = "window-floor-test-model";
const FIXED_WORDS = 3_000;

function inputWithFixedRequest(): AssembleContextBudgetInput {
  const historyMessages: ProviderMessage[] = [
    { role: "system", content: "alpha beta gamma delta ".repeat(FIXED_WORDS / 4) },
    { role: "user", content: "earlier question" },
    { role: "assistant", content: "earlier answer" },
    { role: "user", content: "the new question" }
  ];
  return {
    role: "main",
    historyMessages,
    toolSpecs: undefined,
    modelProfile: resolveModelRuntimeProfile(MODEL),
    selectedModel: MODEL,
    effectiveThinking: false,
    sessionTemplateThinking: false,
    researchOnlyTurn: false,
    modelFamilyTailHint: undefined,
    applyModelFamilySystemHint: (messages) => messages
  };
}

const identity = (messages: ProviderMessage[]) => messages;

afterEach(() => resetLearnedProviderContextLimit());

describe("resolvePromptBudgetForFixedRequest", () => {
  it("passes a request whose fixed part fits, without asking the server", async () => {
    let probes = 0;
    const budget = await resolvePromptBudgetForFixedRequest(
      {
        owner: {
          getServedContextTokens: () => 32_768,
          getMaxPromptTokens: () => 29_491,
          prepareServingModel: async () => void (probes += 1)
        }
      },
      inputWithFixedRequest(),
      identity
    );
    expect(budget).toBe(29_491);
    expect(probes).toBe(0);
  });

  it("names the window and the window it would need when even a fresh read is too small", async () => {
    let probes = 0;
    const failure = await resolvePromptBudgetForFixedRequest(
      {
        owner: {
          getServedContextTokens: () => 2_048,
          getMaxPromptTokens: () => 1_843,
          prepareServingModel: async (_role, _model, options) => {
            expect(options?.force).toBe(true);
            probes += 1;
          }
        }
      },
      inputWithFixedRequest(),
      identity
    ).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(ContextWindowTooSmallError);
    const tooSmall = failure as ContextWindowTooSmallError;
    expect(tooSmall.windowTokens).toBe(2_048);
    expect(tooSmall.neededTokens).toBeGreaterThan(FIXED_WORDS);
    expect(tooSmall.neededTokens % 1_024).toBe(0);
    expect(probes).toBe(1);
  });

  it("trusts the re-read window when the model was reloaded with a larger context", async () => {
    let window = 2_048;
    const budget = await resolvePromptBudgetForFixedRequest(
      {
        owner: {
          getServedContextTokens: () => window,
          getMaxPromptTokens: () => Math.floor(window * 0.9),
          prepareServingModel: async () => void (window = 32_768)
        }
      },
      inputWithFixedRequest(),
      identity
    );
    expect(budget).toBe(29_491);
  });

  it("does not blame the window when the stopped server leaves no window to read", async () => {
    let window: number | undefined = 2_048;
    const budget = await resolvePromptBudgetForFixedRequest(
      {
        owner: {
          getServedContextTokens: () => window,
          getMaxPromptTokens: () => 58_982,
          prepareServingModel: async () => void (window = undefined)
        }
      },
      inputWithFixedRequest(),
      identity
    );
    expect(budget).toBe(58_982);
  });

  it("drops a limit learned before a reload once the served window alone fits", async () => {
    recordProviderContextLimit(2_048, MODEL);
    const budget = await resolvePromptBudgetForFixedRequest(
      {
        owner: {
          getServedContextTokens: () => 32_768,
          getMaxPromptTokens: () => 29_491,
          prepareServingModel: async () => undefined
        }
      },
      inputWithFixedRequest(),
      identity
    );
    expect(budget).toBeGreaterThan(2_048);
  });
});
