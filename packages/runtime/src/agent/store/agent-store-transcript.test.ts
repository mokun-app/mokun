import { describe, expect, it } from "vitest";
import { ObservableAgentState } from "./agent-store-observable.js";
import { TranscriptWriter } from "./agent-store-transcript.js";

function writerOverState(): { state: ObservableAgentState; writer: TranscriptWriter } {
  const state = new ObservableAgentState();
  const writer = new TranscriptWriter({
    getState: () => state.getState(),
    setState: (updater) => state.setState(updater)
  });
  return { state, writer };
}

describe("TranscriptWriter", () => {
  it("numbers added rows from the reset counter and notifies once per row", () => {
    const { state, writer } = writerOverState();
    let notified = 0;
    state.subscribe(() => (notified += 1));
    writer.resetMessageCounter(4);
    writer.applyUserMessage("hello");
    const assistantId = writer.applyAssistantMessage("hi");
    expect(state.getState().messages.map((message) => message.order)).toEqual([5, 6]);
    expect(state.getState().messages[1]!.id).toBe(assistantId);
    expect(notified).toBe(2);
  });

  it("spends no row number when a discarded answer has nothing visible", () => {
    const { state, writer } = writerOverState();
    expect(writer.preserveDiscardedAssistantMessage()).toBeNull();
    writer.applySystemMessage("note");
    expect(state.getState().messages.map((message) => message.order)).toEqual([1]);
  });
});
