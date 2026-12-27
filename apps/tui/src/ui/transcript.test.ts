import { describe, expect, it } from "vitest";

import type { ChatStoreView } from "../../../tauri-gui/src/application/chat-store.js";
import { forDisplay } from "../runtime/sanitize.js";
import { settle } from "../test-support/host.js";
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

function transcript(expanded: boolean, asked: string[]) {
  const view = forDisplay({
    stream: {
      messages,
      liveTurn: null,
      streamingText: "",
      streamingReasoning: "",
      scalars: {},
      transcriptOlderAvailable: false
    }
  }) as unknown as ChatStoreView;
  return new Transcript({
    view: () => view,
    expanded: () => expanded,
    welcome: () => [],
    redraw: () => {},
    details: async (id) => {
      asked.push(id);
      return { success: true, message: { messageId: id, diff: "-\told\n+\tnew" } };
    }
  });
}

const plain = (rows: string[]) => rows.join("\n").replace(/\u001b\[[0-9;]*m/g, "");

describe("transcript", () => {
  it("draws the turn's one rail in order, each prose once", () => {
    const text = plain(transcript(false, []).render(80));
    expect(text.match(/First I read it\./g)).toHaveLength(1);
    expect(text.match(/Done\./g)).toHaveLength(1);
    expect(text.indexOf("First I read it.")).toBeLessThan(text.indexOf("Edited tide.ts"));
    expect(text.indexOf("Edited tide.ts")).toBeLessThan(text.indexOf("Done."));
  });

  it("fetches the diff the wire holds back once a step is opened", async () => {
    const asked: string[] = [];
    transcript(false, asked).render(80);
    expect(asked).toEqual([]);
    const open = transcript(true, asked);
    open.render(80);
    await settle();
    expect(plain(open.render(80))).toContain("+  new");
    expect(asked).toEqual(["t3"]);
  });
});
