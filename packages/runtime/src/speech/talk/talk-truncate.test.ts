import { describe, expect, it } from "vitest";
import type { StoreMessage } from "../../agent/store/agent-store-types.js";
import { cutTranscriptToHeard } from "./talk-truncate.js";

function message(id: string, role: StoreMessage["role"], text: string, extra = {}): StoreMessage {
  return { id, order: 0, role, text, createdAt: 0, ...extra };
}

const FIRST = "The harbour opens at six. Ferries run every half hour.";
const SECOND = "After nine the last boat leaves for the island.";

describe("cutTranscriptToHeard", () => {
  const transcript = [
    message("u1", "user", "When do ferries run?"),
    message("a1", "assistant", FIRST, {
      toolCalls: [{ id: "c1", type: "function", function: { name: "lookup", arguments: "{}" } }]
    }),
    message("t1", "tool", "timetable", { toolCallId: "c1" }),
    message("a2", "assistant", SECOND)
  ];
  const segments = [
    { index: 0, text: FIRST },
    { index: 1, text: SECOND }
  ];

  it("cuts the answer at the last played chunk and keeps the tool pair", () => {
    const end = "The harbour opens at six.".length;
    const cut = cutTranscriptToHeard(transcript, segments, { segment: 0, end });
    expect(cut.kind).toBe("cut");
    if (cut.kind !== "cut") return;
    expect(cut.kept).toBe("The harbour opens at six.");
    expect(cut.original).toBe(FIRST);
    expect(cut.messageId).toBe("a1");
    expect(cut.messages.map((m) => m.id)).toEqual(["u1", "a1", "t1"]);
    expect(cut.messages[1]?.toolCalls).toHaveLength(1);
  });

  it("drops later answers nobody heard and blanks later ones that carry tool calls", () => {
    const withLaterTools = [
      ...transcript.slice(0, 3),
      message("a2", "assistant", SECOND, {
        toolCalls: [{ id: "c2", type: "function", function: { name: "lookup", arguments: "{}" } }]
      }),
      message("t2", "tool", "ok", { toolCallId: "c2" })
    ];
    const cut = cutTranscriptToHeard(withLaterTools, segments, { segment: 0, end: 10 });
    if (cut.kind !== "cut") throw new Error("expected a cut");
    expect(cut.messages.find((m) => m.id === "a2")?.text).toBe("");
    expect(cut.messages.map((m) => m.id)).toContain("t2");
  });

  it("keeps the whole turn and names it when nothing was played", () => {
    expect(cutTranscriptToHeard(transcript, segments, null)).toEqual({
      kind: "untouched",
      messageId: "a2"
    });
  });

  it("finds nothing when the answer never reached the transcript", () => {
    expect(cutTranscriptToHeard(transcript.slice(0, 1), segments, null)).toEqual({ kind: "none" });
    expect(cutTranscriptToHeard(transcript.slice(0, 1), segments, { segment: 0, end: 4 })).toEqual({
      kind: "none"
    });
  });

  it("matches a stored answer that is a prefix of the streamed text", () => {
    const stored = [message("u1", "user", "hi"), message("a1", "assistant", "Short reply.")];
    const cut = cutTranscriptToHeard(stored, [{ index: 0, text: "Short reply. And more" }], {
      segment: 0,
      end: 5
    });
    expect(cut.kind === "cut" && cut.kept).toBe("Short");
  });
});
