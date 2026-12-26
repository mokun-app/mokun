import { describe, expect, it } from "vitest";

import { recordContextTrace, type TraceHost } from "./assemble-request-trace.js";
import { SubmitInputState } from "../host-submit-input-state.js";
import { hostStub } from "../host-stub-test-support.js";

function submitInputOf(traceSubmitId: string): SubmitInputState {
  const submitInput = new SubmitInputState();
  submitInput.beginTrace(traceSubmitId, undefined);
  return submitInput;
}

describe("recordContextTrace", () => {
  it("writes every request component, not only the largest", () => {
    const events: Array<Record<string, unknown>> = [];
    const host = hostStub<TraceHost>({
      activeRunControls: new Map(),
      systemPrompt: "sys",
      traceRecorder: { record: (event: Record<string, unknown>) => events.push(event) },
      submitInput: submitInputOf("s1")
    });
    recordContextTrace(host, {
      selectedModel: "m",
      modelProfile: {} as never,
      samplingParams: {} as never,
      completionMaxTokens: 100,
      effectiveThinking: false,
      transportBodyBytes: 900,
      transportComponents: {
        systemBytes: 300,
        historyTextBytes: 200,
        toolSchemaBytes: 250,
        toolCallArgumentBytes: 10,
        toolResultBytes: 90,
        reasoningContentBytes: 0,
        imageBytes: 0,
        providerExtensionBytes: 5,
        largestRemovableComponent: "system"
      } as never,
      samplingTurnKind: "work",
      chatSeed: undefined,
      requestMessages: [],
      toolSpecs: undefined
    });
    expect(events[0]!.requestBytes).toEqual({
      system: 300,
      history: 200,
      toolSchema: 250,
      toolCalls: 10,
      toolResults: 90,
      reasoning: 0,
      images: 0,
      providerExtensions: 5
    });
  });
});
