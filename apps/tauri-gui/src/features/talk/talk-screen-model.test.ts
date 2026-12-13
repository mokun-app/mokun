import { describe, expect, it } from "vitest";
import type { TalkState } from "../../domain/talk-state.js";
import {
  BEING_SIZE,
  COMPACT_BEING_SIZE,
  talkAnswerText,
  talkBeingSize,
  talkEscapeAction,
  talkPhaseText
} from "./talk-screen-model.js";

const runtime: TalkState = {
  phase: "speaking",
  locale: "en",
  output: "audio",
  streamId: "s1",
  startedAt: 1000,
  lastUserText: undefined,
  status: undefined,
  statusIcon: undefined,
  interruptedMessageId: undefined
};

function assistant(id: string, text: string, startedAt: number | undefined) {
  return {
    id,
    order: Number(id.slice(1)),
    role: "assistant",
    text,
    ...(startedAt === undefined ? {} : { talk: { startedAt } })
  };
}

describe("talkPhaseText", () => {
  it("names the phase, and what the thinking waits for", () => {
    const base = { stage: "running", awaitsAnswer: false } as const;
    expect(talkPhaseText({ ...base, phase: "listening" })).toBe("Listening");
    expect(talkPhaseText({ ...base, phase: "thinking" })).toBe("Thinking it over");
    expect(talkPhaseText({ ...base, phase: "thinking", awaitsAnswer: true })).toBe(
      "Waiting for your answer"
    );
    expect(talkPhaseText({ ...base, phase: "idle", stage: "starting" })).toBe("Starting…");
  });
});

describe("talkAnswerText", () => {
  const messages = [assistant("m1", "Older answer", 500), assistant("m2", "This session", 1000)];

  it("prefers the live text, then this session's last answer", () => {
    const input = { messages, runtime, phase: "speaking" } as const;
    expect(talkAnswerText({ ...input, streamingText: "Live words" })).toBe("Live words");
    expect(talkAnswerText({ ...input, streamingText: null })).toBe("This session");
  });

  it("shows nothing while thinking, without a session, or for another session's answers", () => {
    expect(talkAnswerText({ streamingText: null, messages, runtime, phase: "thinking" })).toBe("");
    expect(talkAnswerText({ streamingText: "x", messages, runtime: null, phase: "speaking" })).toBe(
      ""
    );
    expect(
      talkAnswerText({
        streamingText: null,
        messages: [assistant("m1", "Elsewhere", 5)],
        runtime,
        phase: "listening"
      })
    ).toBe("");
  });
});

describe("talk screen rules", () => {
  it("shrinks the being for a long answer", () => {
    expect(talkBeingSize("short")).toBe(BEING_SIZE);
    expect(talkBeingSize("word ".repeat(60))).toBe(COMPACT_BEING_SIZE);
  });

  it("interrupts a spoken answer on Escape and ends the conversation otherwise", () => {
    expect(talkEscapeAction("speaking")).toBe("interrupt");
    expect(talkEscapeAction("listening")).toBe("end");
    expect(talkEscapeAction("thinking")).toBe("end");
  });
});
