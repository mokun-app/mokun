import { describe, expect, it } from "vitest";

import {
  buildAnthropicThinking,
  resolveAnthropicThinkingContract
} from "./anthropic-thinking-wire.js";

describe("resolveAnthropicThinkingContract", () => {
  it("uses adaptive-always-on for Fable/Mythos and adaptive for Claude 5 / 4.6+", () => {
    expect(resolveAnthropicThinkingContract("claude-fable-5-1").mode).toBe("adaptive-always-on");
    expect(resolveAnthropicThinkingContract("claude-fable-5-1").forbidForcedTools).toBe(true);
    expect(resolveAnthropicThinkingContract("claude-opus-5").mode).toBe("adaptive");
    expect(resolveAnthropicThinkingContract("claude-sonnet-4-6").mode).toBe("adaptive");
    expect(resolveAnthropicThinkingContract("claude-sonnet-4-5").mode).toBe("extended");
    expect(resolveAnthropicThinkingContract("claude-haiku-4-5-20251001").mode).toBe("extended");
  });

  it("marks adaptive-thinking models as rejecting an assistant prefill", () => {
    for (const id of ["claude-fable-5-1", "claude-opus-5", "claude-sonnet-4-6"]) {
      expect(resolveAnthropicThinkingContract(id).acceptsAssistantPrefill).toBe(false);
    }
    for (const id of ["claude-sonnet-4-5", "claude-haiku-4-5-20251001"]) {
      expect(resolveAnthropicThinkingContract(id).acceptsAssistantPrefill).toBe(true);
    }
  });
});

describe("buildAnthropicThinking", () => {
  it("omits budget_tokens on Fable and maps off to adaptive + low effort", () => {
    const on = buildAnthropicThinking({
      modelId: "claude-fable-5-1",
      enableThinking: true,
      reasoningEffort: "high",
      thinkingBudget: 2048,
      maxTokens: 8192
    });
    expect(on.thinking).toEqual({
      type: "adaptive",
      display: "summarized",
      block_binding: { prefix_mismatch_behavior: "drop_block" }
    });
    expect(on.output_config).toEqual({ effort: "high" });

    const off = buildAnthropicThinking({
      modelId: "claude-fable-5-1",
      enableThinking: false,
      reasoningEffort: "none",
      maxTokens: 8192
    });
    expect(off.thinking).toEqual({
      type: "adaptive",
      display: "summarized",
      block_binding: { prefix_mismatch_behavior: "drop_block" }
    });
    expect(off.output_config).toEqual({ effort: "low" });
  });

  it("keeps extended budget_tokens on Haiku/Sonnet 4.5", () => {
    const body = buildAnthropicThinking({
      modelId: "claude-sonnet-4-5",
      enableThinking: true,
      thinkingBudget: 2048,
      maxTokens: 8192
    });
    expect(body.thinking).toEqual({
      type: "enabled",
      budget_tokens: 2048,
      block_binding: { prefix_mismatch_behavior: "drop_block" }
    });
    expect(body.output_config).toBeUndefined();
  });
});

describe("resolveAnthropicThinkingContract system placement", () => {
  it("keeps mid-history system rows only on models that document them", () => {
    for (const model of [
      "claude-fable-5-1",
      "claude-mythos-5",
      "claude-opus-5-5",
      "claude-opus-4-8"
    ]) {
      expect(resolveAnthropicThinkingContract(model).systemPlacement, model).toBe(
        "leading_or_interleaved"
      );
    }
    for (const model of [
      "claude-sonnet-5",
      "claude-sonnet-4-5",
      "claude-haiku-4-5-20251001",
      "claude-opus-4-5"
    ]) {
      expect(resolveAnthropicThinkingContract(model).systemPlacement, model).toBe("leading_only");
    }
  });
});

describe("wire bytes per model id", () => {
  const PINNED = {
    "claude-fable-5-1": {
      c: {
        mode: "adaptive-always-on",
        forbidForcedTools: true,
        omitSampling: true,
        systemPlacement: "leading_or_interleaved",
        acceptsAssistantPrefill: false
      },
      on: {
        thinking: {
          type: "adaptive",
          display: "summarized",
          block_binding: { prefix_mismatch_behavior: "drop_block" }
        },
        output_config: { effort: "max" }
      },
      off: {
        thinking: {
          type: "adaptive",
          display: "summarized",
          block_binding: { prefix_mismatch_behavior: "drop_block" }
        }
      }
    },
    "claude-mythos-5": {
      c: {
        mode: "adaptive-always-on",
        forbidForcedTools: true,
        omitSampling: true,
        systemPlacement: "leading_or_interleaved",
        acceptsAssistantPrefill: false
      },
      on: {
        thinking: {
          type: "adaptive",
          display: "summarized",
          block_binding: { prefix_mismatch_behavior: "drop_block" }
        },
        output_config: { effort: "max" }
      },
      off: {
        thinking: {
          type: "adaptive",
          display: "summarized",
          block_binding: { prefix_mismatch_behavior: "drop_block" }
        }
      }
    },
    "claude-opus-5-5": {
      c: {
        mode: "adaptive",
        forbidForcedTools: false,
        omitSampling: false,
        systemPlacement: "leading_or_interleaved",
        acceptsAssistantPrefill: false
      },
      on: {
        thinking: {
          type: "adaptive",
          display: "summarized",
          block_binding: { prefix_mismatch_behavior: "drop_block" }
        },
        output_config: { effort: "max" }
      },
      off: { thinking: { type: "disabled" } }
    },
    "claude-opus-4-8": {
      c: {
        mode: "adaptive",
        forbidForcedTools: false,
        omitSampling: false,
        systemPlacement: "leading_or_interleaved",
        acceptsAssistantPrefill: false
      },
      on: {
        thinking: {
          type: "adaptive",
          display: "summarized",
          block_binding: { prefix_mismatch_behavior: "drop_block" }
        },
        output_config: { effort: "max" }
      },
      off: { thinking: { type: "disabled" } }
    },
    "claude-sonnet-5": {
      c: {
        mode: "adaptive",
        forbidForcedTools: false,
        omitSampling: false,
        systemPlacement: "leading_only",
        acceptsAssistantPrefill: false
      },
      on: {
        thinking: {
          type: "adaptive",
          display: "summarized",
          block_binding: { prefix_mismatch_behavior: "drop_block" }
        },
        output_config: { effort: "max" }
      },
      off: { thinking: { type: "disabled" } }
    },
    "anthropic/claude-opus-4.6": {
      c: {
        mode: "adaptive",
        forbidForcedTools: false,
        omitSampling: false,
        systemPlacement: "leading_only",
        acceptsAssistantPrefill: false
      },
      on: {
        thinking: {
          type: "adaptive",
          display: "summarized",
          block_binding: { prefix_mismatch_behavior: "drop_block" }
        },
        output_config: { effort: "max" }
      },
      off: { thinking: { type: "disabled" } }
    },
    "claude-sonnet-4-5": {
      c: {
        mode: "extended",
        forbidForcedTools: false,
        omitSampling: false,
        systemPlacement: "leading_only",
        acceptsAssistantPrefill: true
      },
      on: {
        thinking: {
          type: "enabled",
          budget_tokens: 2048,
          block_binding: { prefix_mismatch_behavior: "drop_block" }
        }
      },
      off: { thinking: { type: "disabled" } }
    },
    "claude-haiku-4-5-20251001": {
      c: {
        mode: "extended",
        forbidForcedTools: false,
        omitSampling: false,
        systemPlacement: "leading_only",
        acceptsAssistantPrefill: true
      },
      on: {
        thinking: {
          type: "enabled",
          budget_tokens: 2048,
          block_binding: { prefix_mismatch_behavior: "drop_block" }
        }
      },
      off: { thinking: { type: "disabled" } }
    },
    "claude-3-5-sonnet": {
      c: {
        mode: "extended",
        forbidForcedTools: false,
        omitSampling: false,
        systemPlacement: "leading_only",
        acceptsAssistantPrefill: true
      },
      on: {
        thinking: {
          type: "enabled",
          budget_tokens: 2048,
          block_binding: { prefix_mismatch_behavior: "drop_block" }
        }
      },
      off: { thinking: { type: "disabled" } }
    }
  };
  it.each(Object.entries(PINNED))("%s", (id, want) => {
    expect({
      c: resolveAnthropicThinkingContract(id),
      on: buildAnthropicThinking({
        modelId: id,
        enableThinking: true,
        thinkingBudget: 2048,
        reasoningEffort: "xhigh",
        maxTokens: 8192
      }),
      off: buildAnthropicThinking({ modelId: id, enableThinking: false, maxTokens: 8192 })
    }).toEqual(want);
  });
});
