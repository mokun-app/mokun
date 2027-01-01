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

  it("shows news on a pull request in a line and keeps the request for the model", () => {
    const { state, writer } = writerOverState();
    const news = {
      number: 42,
      url: "https://example.test/pull/42",
      items: [{ kind: "check_failed" as const, name: "unit" }]
    };
    writer.applyUserMessage("Read the failed logs …", undefined, undefined, undefined, {
      pullRequestNews: news
    });
    expect(state.getState().messages[0]).toMatchObject({
      text: "Check failed in #42: unit",
      modelText: "Read the failed logs …",
      pullRequestNews: news
    });
  });

  it("spends no row number when a discarded answer has nothing visible", () => {
    const { state, writer } = writerOverState();
    expect(writer.preserveDiscardedAssistantMessage()).toBeNull();
    writer.applySystemMessage("note");
    expect(state.getState().messages.map((message) => message.order)).toEqual([1]);
  });

  it("takes back the stop line of the turn that goes on, not of an earlier one", () => {
    const { state, writer } = writerOverState();
    writer.applyUserMessage("first");
    writer.applyNotice("run_stopped", {});
    writer.applyUserMessage("second");
    writer.applyNotice("run_stopped", {});
    writer.applyAssistantMessage("Run cancelled.");
    writer.applyResume();
    const shown = state.getState().messages.filter((message) => message.audience !== "control");
    expect(shown.map((message) => message.noticeKind ?? message.text)).toEqual([
      "first",
      "run_stopped",
      "second",
      "Run cancelled."
    ]);
  });
});
