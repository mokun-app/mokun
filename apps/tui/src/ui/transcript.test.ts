import { describe, expect, it, vi } from "vitest";

import type { ChatStoreView } from "../../../tauri-gui/src/application/chat-store.js";
import { forDisplay } from "../runtime/sanitize.js";
import { settle } from "../test-support/host.js";
import { Folds } from "./folds.js";
import { followTerminal } from "./theme.js";
import { Transcript } from "./transcript.js";

const step = (id: string, kind: string, title: string, extra: object = {}) => ({
  id,
  kind,
  phase: "completed",
  title,
  summary: "",
  icon: "tool",
  ...extra
});
const tool = (order: number, callId: string, presentation: object) => ({
  id: `t${order}`,
  order,
  role: "tool",
  text: "",
  createdAt: 0,
  toolCallId: callId,
  presentation: {
    kind: "tool",
    phase: "completed",
    title: "Edited",
    summary: "",
    icon: "write",
    ...presentation
  }
});
const messages = [
  { id: "u", order: 1, role: "user", text: "Fix the tide table", createdAt: 0 },
  { id: "a1", order: 2, role: "assistant", text: "First I read it.", createdAt: 0 },
  tool(3, "c1", { additions: 1, deletions: 1 }),
  {
    id: "a2",
    order: 4,
    role: "assistant",
    text: "Done.",
    createdAt: 0,
    turnPresentation: {
      turnId: "turn",
      startedAt: 0,
      steps: [
        step("s1", "answer", "", { summary: "First I read it.", messageId: "a1" }),
        step("s2", "tool", "Edited tide.ts", { toolCallId: "c1", additions: 1, deletions: 1 }),
        step("s3", "answer", "", { summary: "Done.", messageId: "a2" })
      ]
    }
  }
];

const wide = { width: 80, height: 40, shift: false, alt: false, ctrl: false } as const;

/** A left click on the first row that holds this text. */
function click(shown: Transcript, text: string): void {
  const y = shown.render(80).findIndex((row) => plain([row]).includes(text));
  shown.handleMouse({ ...wide, type: "click", button: "left", x: 4, y, screenX: 4, screenY: y });
}

function transcript(
  stream: Record<string, unknown> = {},
  answers: { turn?: unknown; asked?: string[] } = {}
) {
  const viewOf = (part: Record<string, unknown>) =>
    forDisplay({
      stream: {
        messages,
        liveTurn: null,
        streamingText: "",
        streamingReasoning: "",
        scalars: {},
        transcriptOlderAvailable: false,
        ...part
      }
    }) as unknown as ChatStoreView;
  let view = viewOf(stream);
  const shown = new Transcript({
    view: () => view,
    folds: new Folds(),
    waiting: () => false,
    hold: () => {},
    redraw: () => {},
    openAgent: (id) => answers.asked?.push(id),
    turn: async () => answers.turn ?? null,
    details: async (id) => {
      answers.asked?.push(id);
      return { success: true, message: { messageId: id, diff: "-\told\n+\tnew" } };
    }
  });
  const show = (part: Record<string, unknown>) => void (view = viewOf(part));
  return Object.assign(shown, { show });
}

const plain = (rows: string[]) => rows.join("\n").replace(/\u001b\[[0-9;]*m/g, "");
const LONG = "The bridge was measured at low water, so every later height is off by one tide.";

/** An answer whose only step is a thought the wire cut short. */
const thoughtful = (reasoning: string, extra: object = {}) => ({
  turnId: "thinks",
  startedAt: 0,
  steps: [step("think", "thinking", "Thinking", { reasoning, thinkingDurationMs: 14_000 })],
  ...extra
});

describe("transcript", () => {
  it("times each running thought on its own, however rarely it looks", () => {
    vi.useFakeTimers();
    const liveTurn = { turnId: "live", startedAt: 0, steps: [] as object[] };
    const stream = {
      messages: [],
      liveTurn,
      streamingReasoning: "Low",
      scalars: { generating: true }
    };
    const shown = transcript(stream);
    shown.render(80);
    vi.advanceTimersByTime(9_000);
    expect(plain(shown.render(80))).toContain("Thinking for 9s");
    const steps = [step("s1", "tool", "Read tide.ts", { toolCallId: "c1" })];
    shown.show({ ...stream, liveTurn: { ...liveTurn, steps }, streamingReasoning: "High" });
    shown.render(80);
    vi.advanceTimersByTime(2_000);
    expect(plain(shown.render(80))).toContain("Thinking for 2s");
    vi.useRealTimers();
  });

  it("draws the turn's one rail in order, each prose once", () => {
    const text = plain(transcript().render(80));
    expect(text.match(/First I read it\./g)).toHaveLength(1);
    expect(text.match(/Done\./g)).toHaveLength(1);
    expect(text.indexOf("First I read it.")).toBeLessThan(text.indexOf("Edited tide.ts"));
    expect(text.indexOf("Edited tide.ts")).toBeLessThan(text.indexOf("Done."));
  });

  it("starts the question and the answer in the same column", () => {
    followTerminal({ background: { r: 20, g: 20, b: 20 }, foreground: { r: 230, g: 230, b: 230 } });
    const rows = plain(transcript().render(80)).split("\n");
    const column = (text: string) => rows.find((row) => row.includes(text))!.indexOf(text);
    expect(column("Fix the tide table")).toBe(2);
    expect(column("Done.")).toBe(2);
    followTerminal({});
  });

  it("opens a group and then a step by click, and fetches the diff the wire holds back", async () => {
    const asked: string[] = [];
    const shown = transcript({}, { asked });
    click(shown, "Edited tide.ts");
    expect(plain(shown.render(80))).toContain("⌄ Edited tide.ts");
    expect(asked).toEqual([]);
    click(shown, "│  › Edited tide.ts");
    shown.render(80);
    await settle();
    expect(plain(shown.render(80))).toContain("+   new");
    expect(asked).toEqual(["t3"]);
  });

  it("says how long a thought took and shows all of it once opened", async () => {
    const turnPresentation = thoughtful(LONG.slice(0, 20), { bodiesDeferred: true });
    const stored = { id: "a", order: 1, role: "assistant", text: "Fixed.", createdAt: 0 };
    const shown = transcript(
      { messages: [{ ...stored, turnPresentation }] },
      { turn: { turn: { turnId: "thinks", turnPresentation: thoughtful(LONG) } } }
    );
    const shut = plain(shown.render(80));
    expect(shut).toContain("› Thought for 14s");
    expect(shut).not.toContain("The bridge");
    click(shown, "Thought for 14s");
    shown.render(80);
    await settle();
    expect(plain(shown.render(200))).toContain(LONG);
  });

  it("names the pictures of a message and prints no address of a local file", () => {
    const sent = { id: "u", order: 1, role: "user", text: "Look", createdAt: 0 };
    const said = { id: "a", order: 2, role: "assistant", createdAt: 0 };
    const text = plain(
      transcript({
        messages: [
          { ...sent, attachmentPaths: ["/store/chat/tide.png"] },
          { ...said, text: "Low water [1](<file:///w/tide table.md>)." }
        ]
      }).render(80)
    );
    expect(text).toContain("⎘ tide.png");
    expect(text).toContain("Low water 1.");
  });

  it("shows a running thought as one line, not as its text", () => {
    const live = transcript({
      messages: [],
      streamingReasoning: LONG,
      scalars: { generating: true }
    });
    const text = plain(live.render(80));
    expect(text).toContain("Thinking");
    expect(text).not.toContain("bridge");
  });
});
