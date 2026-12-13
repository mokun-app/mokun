import { describe, expect, it } from "vitest";
import type { ChatMessage, TurnPresentationView } from "../../domain/presentation.js";
import { arrangeTimelineRows, withoutOutlineSteps } from "./timeline-outline.js";

function message(
  id: string,
  role: ChatMessage["role"],
  extra: Partial<ChatMessage> = {}
): ChatMessage {
  return { id, order: 0, role, text: "", createdAt: 0, audience: "user", ...extra };
}

const presentation = {
  kind: "tool",
  phase: "completed",
  title: "t",
  summary: "",
  icon: "tool"
} as const;

const chapter = message("ch", "tool", {
  toolCallId: "c1",
  presentation: { ...presentation, chapter: { title: "Deploy" } }
});
const sideTask = message("st", "tool", {
  toolCallId: "c2",
  presentation: {
    ...presentation,
    sideTask: { title: "Tests", summary: "", prompt: "p", status: "offered" }
  }
});

const emailDraft = message("em", "tool", {
  toolCallId: "c3",
  presentation: {
    ...presentation,
    emailDraft: {
      to: ["legal@example.com"],
      cc: [],
      bcc: [],
      subject: "Hello",
      body: "Hi",
      mailtoUrl: "mailto:legal@example.com"
    }
  }
});

const places = message("pl", "tool", {
  toolCallId: "c4",
  presentation: {
    ...presentation,
    places: {
      places: [
        {
          name: "Café Beispiel",
          searchQuery: "Café Beispiel",
          appleMapsUrl: "https://maps.apple.com/?q=Caf%C3%A9",
          googleMapsUrl: "https://www.google.com/maps/search/?api=1&query=Caf%C3%A9"
        }
      ]
    }
  }
});
const followUps = message("fu", "tool", {
  toolCallId: "c5",
  presentation: { ...presentation, followUps: { suggestions: ["Zeig mehr"] } }
});

describe("arrangeTimelineRows", () => {
  it("attaches the place card to the answer row and leaves the follow-up chips after it", () => {
    const messages = [message("u1", "user"), places, message("a1", "assistant"), followUps];
    const arranged = arrangeTimelineRows(messages, new Set(["pl", "fu"]));
    expect(arranged.rows.map((row) => row.id)).toEqual(["u1", "a1", "fu"]);
    expect(arranged.attachedCards.get("a1")?.map((card) => card.id)).toEqual(["pl"]);
    expect(arranged.redirect.get("pl")).toBe("a1");
    expect([...arranged.outlineCallIds]).toEqual(["c4", "c5"]);
  });

  it("attaches the email draft card of a rail-owned span to the answer row", () => {
    const messages = [message("u1", "user"), emailDraft, message("a1", "assistant")];
    const arranged = arrangeTimelineRows(messages, new Set(["em"]));
    expect(arranged.rows.map((row) => row.id)).toEqual(["u1", "a1"]);
    expect(arranged.attachedCards.get("a1")?.map((card) => card.id)).toEqual(["em"]);
    expect(arranged.redirect.get("em")).toBe("a1");
    expect([...arranged.outlineCallIds]).toEqual(["c3"]);
  });

  it("attaches to the span's last assistant row, in wire order", () => {
    const messages = [
      message("u1", "user"),
      emailDraft,
      message("a1", "assistant", { text: "Draft:" }),
      places,
      message("a2", "assistant", { text: "Done." })
    ];
    const arranged = arrangeTimelineRows(messages, new Set(["em", "pl"]));
    expect(arranged.rows.map((row) => row.id)).toEqual(["u1", "a1", "a2"]);
    expect(arranged.attachedCards.get("a2")?.map((card) => card.id)).toEqual(["em", "pl"]);
    expect(arranged.attachedCards.has("a1")).toBe(false);
  });

  it("keeps a card of an answerless span as its own row", () => {
    const arranged = arrangeTimelineRows([message("u1", "user"), emailDraft], new Set(["em"]));
    expect(arranged.rows.map((row) => row.id)).toEqual(["u1", "em"]);
    expect(arranged.attachedCards.size).toBe(0);
    expect(arranged.redirect.has("em")).toBe(false);
  });

  it("lifts outline rows out of a rail-owned span", () => {
    const messages = [
      message("u1", "user"),
      message("t1", "tool", { toolCallId: "x" }),
      chapter,
      sideTask,
      message("a1", "assistant", { text: "done" }),
      message("u2", "user")
    ];
    const suppressed = new Set(["t1", "ch", "st"]);
    const arranged = arrangeTimelineRows(messages, suppressed);
    expect(arranged.rows.map((row) => row.id)).toEqual(["u1", "ch", "a1", "u2"]);
    expect(arranged.attachedCards.get("a1")?.map((card) => card.id)).toEqual(["st"]);
    expect(arranged.redirect.get("t1")).toBe("a1");
    expect(arranged.redirect.get("st")).toBe("a1");
    expect([...arranged.outlineCallIds].sort()).toEqual(["c1", "c2"]);
  });

  it("keeps rows in wire order when nothing is suppressed", () => {
    const messages = [message("u1", "user"), chapter, message("a1", "assistant"), sideTask];
    expect(arrangeTimelineRows(messages, new Set()).rows.map((row) => row.id)).toEqual([
      "u1",
      "ch",
      "a1",
      "st"
    ]);
  });

  it("redirects hidden rows of an answerless span to its user message", () => {
    const arranged = arrangeTimelineRows(
      [message("u1", "user"), message("t1", "tool")],
      new Set(["t1"])
    );
    expect(arranged.rows.map((row) => row.id)).toEqual(["u1"]);
    expect(arranged.redirect.get("t1")).toBe("u1");
  });
});

describe("withoutOutlineSteps", () => {
  it("drops the outline tools' steps and keeps the reference otherwise", () => {
    const turn: TurnPresentationView = {
      turnId: "t",
      startedAt: 0,
      steps: [
        {
          id: "s1",
          kind: "tool",
          phase: "completed",
          title: "Read",
          summary: "",
          icon: "read",
          toolCallId: "x"
        },
        {
          id: "s2",
          kind: "tool",
          phase: "completed",
          title: "Chapter",
          summary: "",
          icon: "read",
          toolCallId: "c1"
        }
      ]
    };
    expect(withoutOutlineSteps(turn, new Set(["c1"])).steps.map((step) => step.id)).toEqual(["s1"]);
    expect(withoutOutlineSteps(turn, new Set())).toBe(turn);
    expect(withoutOutlineSteps(turn, new Set(["zzz"]))).toBe(turn);
  });
});
