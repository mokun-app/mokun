import { describe, expect, it } from "vitest";

import { LiveTurnTracker } from "./live-turn-tracker.js";
import { ThoughtEpisodes } from "./thought-episodes.js";

const headOf = (text: string): string => `${text.slice(0, 40)}…`;

describe("ThoughtEpisodes", () => {
  it("hands out the open thought once and closes it", () => {
    const episodes = new ThoughtEpisodes();
    episodes.record("first thought");
    expect(episodes.seal()).toBe("first thought");
    expect(episodes.seal()).toBe("");
  });

  it("starts the next thought after what the finished one took", () => {
    const episodes = new ThoughtEpisodes();
    episodes.record("alpha beta");
    episodes.seal();
    episodes.record("alpha beta gamma delta");
    expect(episodes.seal()).toBe("gamma delta");
  });

  it("shows the open thought without the finished ones and without sealing", () => {
    const episodes = new ThoughtEpisodes();
    expect(episodes.openBody("alpha beta")).toBe("alpha beta");
    episodes.record("alpha beta");
    episodes.seal();
    expect(episodes.openBody("alpha beta")).toBe("");
    expect(episodes.openBody("alpha beta gamma")).toBe("gamma");
    expect(episodes.openBody("unrelated stream")).toBe("unrelated stream");
    episodes.record("alpha beta gamma");
    expect(episodes.seal()).toBe("gamma");
  });

  it("seals with the cumulative stream to the open thought's own text", () => {
    const episodes = new ThoughtEpisodes();
    episodes.record("alpha");
    episodes.seal();
    episodes.record("alpha beta");
    expect(episodes.sealWith("alpha beta")).toBe("beta");
    // Nothing recorded and nothing new: no text, boundary kept.
    expect(episodes.sealWith("alpha beta")).toBe("");
  });

  it("shows a text that is not the stream as given and keeps the boundary", () => {
    const episodes = new ThoughtEpisodes();
    episodes.record("alpha");
    episodes.seal();
    expect(episodes.sealWith("beta only")).toBe("beta only");
    episodes.record("alpha beta gamma");
    expect(episodes.sealWith("gamma")).toBe("gamma");
    expect(episodes.openBody("alpha beta gamma delta")).toBe("delta");
  });

  it("takes a fresh stream whole", () => {
    const episodes = new ThoughtEpisodes();
    episodes.record("alpha beta");
    episodes.seal();
    episodes.record("unrelated stream");
    expect(episodes.seal()).toBe("unrelated stream");
  });
});

describe("LiveTurnTracker thought bodies", () => {
  const longThought = `Plan the garden beds. ${"Compare sun exposure and soil depth. ".repeat(60)}`;

  it("keeps the whole reasoning when a tool seals the thought", () => {
    const tracker = new LiveTurnTracker();
    tracker.upsertThinking(headOf(longThought), longThought);
    expect(tracker.getPresentation()!.steps[0]!.reasoning).toBe(headOf(longThought));
    tracker.upsertTool({ toolCallId: "c1", toolName: "workspace_read", args: { path: "a.md" } });
    const [thought] = tracker.getPresentation()!.steps;
    expect(thought!.phase).toBe("completed");
    expect(thought!.reasoning).toBe(longThought.trim());
  });

  it("keeps the whole reasoning when answer text seals the thought", () => {
    const tracker = new LiveTurnTracker();
    tracker.upsertThinking(headOf(longThought), longThought);
    tracker.completeThinking();
    expect(tracker.getPresentation()!.steps[0]!.reasoning).toBe(longThought.trim());
  });

  it("gives a later thought only its own text", () => {
    const tracker = new LiveTurnTracker();
    const second = `${longThought}Then check the watering schedule.`;
    tracker.upsertThinking(headOf(longThought), longThought);
    tracker.completeThinking();
    tracker.upsertThinking(headOf(second), second);
    tracker.completeThinking();
    const steps = tracker.getPresentation()!.steps;
    expect(steps).toHaveLength(2);
    expect(steps[0]!.reasoning).toBe(longThought.trim());
    expect(steps[1]!.reasoning).toBe("Then check the watering schedule.");
  });

  it("opens no thought for the finished reasoning re-sent with each answer delta", () => {
    const tracker = new LiveTurnTracker();
    tracker.upsertThinking(headOf(longThought), longThought);
    tracker.completeThinking();
    for (let delta = 0; delta < 3; delta++) {
      tracker.upsertThinking(headOf(longThought), longThought);
      tracker.completeThinking();
    }
    const steps = tracker.getPresentation()!.steps;
    expect(steps).toHaveLength(1);
    expect(steps[0]!.phase).toBe("completed");
    expect(steps[0]!.reasoning).toBe(longThought.trim());

    const resumed = `${longThought}Check the frost dates first.`;
    tracker.upsertThinking(headOf(resumed), resumed);
    const after = tracker.getPresentation()!.steps;
    expect(after).toHaveLength(2);
    expect(after[1]!.phase).toBe("running");
  });

  it("still lets the committed reasoning replace the body", () => {
    const tracker = new LiveTurnTracker();
    tracker.upsertThinking(headOf(longThought), longThought);
    tracker.completeThinking("Final reasoning of the call.");
    expect(tracker.getPresentation()!.steps[0]!.reasoning).toBe("Final reasoning of the call.");
  });
});
