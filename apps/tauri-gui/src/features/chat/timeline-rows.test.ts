import { describe, expect, it } from "vitest";
import { buildTimelineRows } from "./timeline-rows.js";

function step(id: string, toolCallId?: string): Record<string, unknown> {
  return {
    id,
    kind: "tool",
    phase: "completed",
    title: "Searched the web",
    summary: "Searched the web",
    icon: "search",
    ...(toolCallId ? { toolCallId } : {})
  };
}

function wire(): Record<string, unknown>[] {
  return [
    { id: "u1", order: 1, role: "user", text: "Find it", createdAt: 1 },
    {
      id: "t1",
      order: 2,
      role: "tool",
      text: "results",
      toolCallId: "c1",
      presentation: {
        kind: "tool",
        phase: "completed",
        title: "Web",
        summary: "Web",
        icon: "search"
      }
    },
    {
      id: "a1",
      order: 3,
      role: "assistant",
      text: "Here it is [1]",
      citations: [{ url: "https://example.com/a", title: "A" }],
      turnPresentation: { turnId: "turn-1", startedAt: 1, steps: [step("s1", "c1")] }
    },
    { id: "u2", order: 4, role: "user", text: "Thanks" },
    { id: "a2", order: 5, role: "assistant", text: "You are welcome" }
  ];
}

describe("buildTimelineRows", () => {
  it("hides tool rows owned by the rail and keeps the sources the answer carries", () => {
    const { rows } = buildTimelineRows(wire(), null);
    expect(rows.map((row) => row.id)).toEqual(["u1", "a1", "u2", "a2"]);
    expect(rows[1]?.citations?.map((citation) => citation.url)).toEqual(["https://example.com/a"]);
  });

  it("folds the rail-owned e-mail draft card into the answer row, stable across rebuilds", () => {
    const messages = wire();
    messages.splice(2, 0, {
      id: "em",
      order: 2.5,
      role: "tool",
      text: "drafted",
      toolCallId: "c9",
      presentation: {
        kind: "tool",
        phase: "completed",
        title: "Draft",
        summary: "Draft",
        icon: "envelope",
        emailDraft: {
          to: ["legal@example.com"],
          cc: [],
          bcc: [],
          subject: "Hello",
          body: "Hi **there**",
          mailtoUrl: "mailto:legal@example.com"
        }
      }
    });
    messages[3] = {
      ...messages[3],
      turnPresentation: {
        turnId: "turn-1",
        startedAt: 1,
        steps: [step("s1", "c1"), step("s9", "c9")]
      }
    };
    const first = buildTimelineRows(messages, null);
    expect(first.rows.map((row) => row.id)).toEqual(["u1", "a1", "u2", "a2"]);
    expect(first.rows[1]?.attachedCards?.map((card) => card.id)).toEqual(["em"]);
    expect(first.rows[1]?.turnPresentation?.steps.map((item) => item.id)).toEqual(["s1"]);
    expect(first.redirect.get("em")).toBe("a1");
    expect(buildTimelineRows(messages, null).rows[1]).toBe(first.rows[1]);
  });

  it("drops control-audience rows and malformed rows", () => {
    const { rows } = buildTimelineRows(
      [
        ...wire(),
        { id: "c1", order: 6, role: "assistant", text: "steer", audience: "control" },
        { id: "", order: 7 }
      ],
      null
    );
    expect(rows.map((row) => row.id)).toEqual(["u1", "a1", "u2", "a2"]);
  });

  it("keeps row identity across rebuilds from the same wire objects", () => {
    const messages = wire();
    const first = buildTimelineRows(messages, null).rows;
    const second = buildTimelineRows([...messages], null).rows;
    expect(second).toHaveLength(first.length);
    second.forEach((row, index) => expect(row).toBe(first[index]));
  });

  it("re-creates only the row whose wire message changed", () => {
    const messages = wire();
    const first = buildTimelineRows(messages, null).rows;
    const edited = [...messages];
    edited[4] = { ...messages[4]!, text: "You are very welcome" };
    const second = buildTimelineRows(edited, null).rows;
    expect(second.slice(0, 3).every((row, index) => row === first[index])).toBe(true);
    expect(second[3]).not.toBe(first[3]);
    expect(second[3]?.text).toBe("You are very welcome");
  });

  it("hides mid-turn assistants that only carried tool calls or reasoning", () => {
    const rail = { turnId: "turn-2", startedAt: 1, steps: [step("s1", "c1"), step("s2", "c2")] };
    const messages = [
      { id: "u1", order: 1, role: "user", text: "Extend the module" },
      { id: "a1", order: 2, role: "assistant", text: "", toolCalls: [{ id: "c1" }] },
      { id: "t1", order: 3, role: "tool", text: "edited", toolCallId: "c1" },
      { id: "a2", order: 4, role: "assistant", text: "", reasoning: "Next the test." },
      { id: "t2", order: 5, role: "tool", text: "ok", toolCallId: "c2" },
      { id: "a3", order: 6, role: "assistant", text: "Done.", turnPresentation: rail }
    ];
    const { rows } = buildTimelineRows(messages, null);
    expect(rows.map((row) => row.id)).toEqual(["u1", "a3"]);
    expect(rows[1]?.reasoning).toBe("Next the test.");

    const running = buildTimelineRows(messages.slice(0, 3), rail);
    expect(running.rows.map((row) => row.id)).toEqual(["u1"]);
  });

  it("hides exactly the rows an answer step names, whatever their text", () => {
    const long = "x".repeat(4_200);
    const answer = (id: string, messageId: string | undefined, summary: string) => ({
      ...step(id),
      kind: "answer",
      summary,
      ...(messageId ? { messageId } : {})
    });
    const rail = {
      turnId: "turn-4",
      startedAt: 1,
      steps: [
        answer("s1", "a1", `${long.slice(0, 3_997)}…`),
        answer("s2", "a2", "Reading the log."),
        answer("s3", undefined, "Nothing names a row")
      ]
    };
    const messages = [
      { id: "u1", order: 1, role: "user", text: "Fix it" },
      { id: "a1", order: 2, role: "assistant", text: long, toolCalls: [{ id: "c1" }] },
      // Same words as a rail step, but the step names a2, not this row.
      { id: "a1b", order: 3, role: "assistant", text: "Reading the log." },
      {
        id: "a2",
        order: 4,
        role: "assistant",
        text: "Reading the log.",
        toolCalls: [{ id: "c2" }]
      },
      { id: "a3", order: 5, role: "assistant", text: "Fixed.", turnPresentation: rail }
    ];
    expect(buildTimelineRows(messages, null).rows.map((row) => row.id)).toEqual([
      "u1",
      "a1b",
      "a3"
    ]);
  });

  it("keeps a mid-turn assistant whose text is still deferred", () => {
    const rail = { turnId: "turn-3", startedAt: 1, steps: [step("s1", "c1")] };
    const messages = [
      { id: "u1", order: 1, role: "user", text: "Go" },
      { id: "a1", order: 2, role: "assistant", text: "", textDeferred: true },
      { id: "t1", order: 3, role: "tool", text: "ok", toolCallId: "c1" },
      { id: "a2", order: 4, role: "assistant", text: "Done.", turnPresentation: rail }
    ];
    expect(buildTimelineRows(messages, null).rows.map((row) => row.id)).toEqual(["u1", "a1", "a2"]);
  });

  it("owns the trailing span's tools by the live rail", () => {
    const messages = [
      ...wire(),
      { id: "u3", order: 6, role: "user", text: "More" },
      { id: "t2", order: 7, role: "tool", text: "x", toolCallId: "c2" }
    ];
    const live = { turnId: "live", startedAt: 9, steps: [step("s2", "c2")] };
    const withLive = buildTimelineRows(messages, live);
    expect(withLive.liveSteps).toBe(true);
    expect(withLive.live?.turnId).toBe("live");
    expect(withLive.rows.map((row) => row.id)).not.toContain("t2");
    const without = buildTimelineRows(messages, null);
    expect(without.liveSteps).toBe(false);
    expect(without.live).toBeNull();
    expect(without.rows.map((row) => row.id)).toContain("t2");
  });
});
