import { describe, expect, it } from "vitest";
import { DEFAULT_MAX_CONTEXT_TOKENS } from "@mokun/core";

import {
  currentObservedUserInput,
  observedToolResultsFrom,
  runWithObservedToolResults,
  currentToolCallSignal,
  currentToolContextBudget,
  runWithToolCallSignal,
  runWithToolContextBudget,
  scaleToolBudget,
  toolBudgetScale,
  toolCallAborted,
  toolCallTimeoutSignal
} from "./tool-call-context.js";

describe("tool-call-context", () => {
  it("exposes the call's signal and budget inside the scope only", async () => {
    const controller = new AbortController();
    expect(currentToolCallSignal()).toBeUndefined();
    await runWithToolContextBudget(32_768, () =>
      runWithToolCallSignal(controller.signal, async () => {
        await Promise.resolve();
        expect(currentToolContextBudget()).toBe(32_768);
        expect(toolCallAborted()).toBe(false);
        controller.abort();
        expect(toolCallAborted()).toBe(true);
        expect(toolCallTimeoutSignal(60_000).aborted).toBe(true);
      })
    );
    expect(currentToolContextBudget()).toBeUndefined();
    expect(toolCallTimeoutSignal(60_000).aborted).toBe(false);
  });
});

describe("scaleToolBudget", () => {
  it("keeps the base at the default window and scales around it within bounds", () => {
    expect(scaleToolBudget(6_000, DEFAULT_MAX_CONTEXT_TOKENS)).toBe(6_000);
    expect(scaleToolBudget(6_000, DEFAULT_MAX_CONTEXT_TOKENS * 2)).toBe(12_000);
    expect(scaleToolBudget(6_000, 1_000)).toBe(900);
    expect(scaleToolBudget(6_000, 10_000_000)).toBe(24_000);
    expect(scaleToolBudget(6_000, undefined)).toBe(6_000);
  });

  it("reads the running call's budget when none is passed", async () => {
    await runWithToolContextBudget(DEFAULT_MAX_CONTEXT_TOKENS / 2, () => {
      expect(toolBudgetScale()).toBe(0.5);
      expect(scaleToolBudget(6_000)).toBe(3_000);
    });
  });
});

describe("observed user input", () => {
  it("rides along with the tool results: the user's texts, and whether anything was not text", () => {
    const results = observedToolResultsFrom([
      { role: "system", content: "Regeln mit 650 Zeilen" },
      { role: "user", content: "Preis 3,99 € pro Monat" },
      {
        role: "assistant",
        content: "",
        tool_calls: [{ id: "a", function: { name: "workspace_read", arguments: '{"path":"x"}' } }]
      },
      { role: "tool", tool_call_id: "a", content: "Zeile 12.400" },
      {
        role: "user",
        content: [
          { type: "text", text: "Und das Logo hier" },
          { type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } }
        ]
      }
    ]);
    expect([...results]).toEqual([
      { toolName: "workspace_read", args: '{"path":"x"}', content: "Zeile 12.400" }
    ]);
    expect(results.user).toEqual({
      texts: ["Preis 3,99 € pro Monat", "Und das Logo hier"],
      nonText: true
    });
    expect(currentObservedUserInput()).toBeUndefined();
    runWithObservedToolResults(
      () => results,
      () => expect(currentObservedUserInput()?.texts).toHaveLength(2)
    );
  });
});
