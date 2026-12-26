import { describe, expect, it } from "vitest";

import type { MessageContent, ProviderMessage } from "../../../provider/openai-provider-types.js";
import { AgentEventEmitter } from "../../events.js";
import { wrapSkillBody } from "../../../skills/skill-history.js";
import { HistoryManager } from "./history-manager.js";
import type { ContextRemovalEvent } from "../../turn/history/history-manager-types.js";

function makeHistory(): { history: HistoryManager; removals: ContextRemovalEvent[] } {
  const history = new HistoryManager(
    "test",
    new AgentEventEmitter(),
    {} as never,
    async (role) => ({ role, modelId: "test-model", source: "default" as const }),
    1_000_000
  );
  const removals: ContextRemovalEvent[] = [];
  history.onContextRemoved = (event) => removals.push(event);
  return { history, removals };
}

/** An invented data URL of exactly `chars` characters. */
function dataUrl(chars: number, fill = "Q"): string {
  const head = "data:image/png;base64,";
  return `${head}${fill.repeat(Math.max(0, chars - head.length))}`;
}

function image(chars: number, fill?: string): MessageContent {
  return { type: "image_url", image_url: { url: dataUrl(chars, fill) } };
}

function text(value: string): MessageContent {
  return { type: "text", text: value };
}

function parts(message: ProviderMessage | undefined): MessageContent[] {
  expect(Array.isArray(message?.content)).toBe(true);
  return message!.content as MessageContent[];
}

function textOf(part: MessageContent | undefined): string {
  expect(part?.type).toBe("text");
  return (part as { text: string }).text;
}

function imageCount(message: ProviderMessage | undefined): number {
  return parts(message).filter((part) => part.type === "image_url").length;
}

describe("shrinkMessagesForProviderPayload images", () => {
  it("keeps array content structured and replaces an oversize image with a notice naming its path", () => {
    const { history, removals } = makeHistory();
    history.setHistory([
      { role: "user", content: "check the landing page" },
      {
        role: "user",
        content: [text("[Browser vision]"), text("- /work/shots/landing-hero.png"), image(300_000)]
      },
      { role: "assistant", content: "looking" },
      { role: "user", content: "and the footer too" }
    ]);

    history.shrinkMessagesForProviderPayload(6_000);

    const shrunk = history.getHistory()[1];
    const content = parts(shrunk);
    expect(content).toHaveLength(3);
    expect(textOf(content[0])).toBe("[Browser vision]");
    expect(textOf(content[1])).toBe("- /work/shots/landing-hero.png");
    expect(textOf(content[2])).toContain("[Image omitted:");
    expect(textOf(content[2])).toContain("/work/shots/landing-hero.png");
    expect(JSON.stringify(history.getHistory())).not.toContain("base64");
    expect(removals.at(-1)?.reason).toContain("1 image(s) elided");
  });

  it("pairs each elided image with the path listed at its position", () => {
    const { history } = makeHistory();
    history.setHistory([
      { role: "user", content: "compare the decks" },
      {
        role: "user",
        content: [
          text("- /work/decks/q1-sheet.png\n- /work/decks/q2-sheet.png"),
          image(80_000),
          image(90_000)
        ]
      },
      { role: "assistant", content: "ok" },
      { role: "user", content: "go on" }
    ]);

    history.shrinkMessagesForProviderPayload(6_000);

    const content = parts(history.getHistory()[1]);
    expect(textOf(content[1])).toContain("(/work/decks/q1-sheet.png)");
    expect(textOf(content[1])).not.toContain("q2-sheet");
    expect(textOf(content[2])).toContain("(/work/decks/q2-sheet.png)");
  });

  it("elides older images first and keeps the newest while the limit allows it", () => {
    const { history } = makeHistory();
    history.setHistory([
      { role: "user", content: [text("first shot"), image(1_800, "A")] },
      { role: "assistant", content: "seen" },
      { role: "user", content: [text("second shot"), image(1_800, "B")] },
      { role: "assistant", content: "seen" },
      { role: "user", content: [text("third shot"), image(1_800, "C")] }
    ]);

    history.shrinkMessagesForProviderPayload(3_000);

    const stored = history.getHistory();
    expect(imageCount(stored[0])).toBe(0);
    expect(textOf(parts(stored[0])[1])).toContain("[Image omitted:");
    expect(imageCount(stored[2])).toBe(0);
    expect(imageCount(stored[4])).toBe(1);
    expect(JSON.stringify(stored[4])).toContain("CCCC");
  });

  it("gives every image up once the limit is below the newest one", () => {
    const { history } = makeHistory();
    history.setHistory([
      { role: "user", content: [text("only shot"), image(5_000)] },
      { role: "user", content: [text("latest"), image(5_000)] }
    ]);

    history.shrinkMessagesForProviderPayload(2_500);

    const stored = history.getHistory();
    expect(imageCount(stored[0])).toBe(0);
    expect(imageCount(stored[1])).toBe(0);
    expect(textOf(parts(stored[1])[0])).toBe("latest");
  });

  it("drops a message's own images before cutting its text", () => {
    const { history } = makeHistory();
    const note = "n".repeat(2_500);
    history.setHistory([
      { role: "user", content: [text(note), image(1_000)] },
      { role: "assistant", content: "ok" },
      { role: "user", content: "next" }
    ]);

    history.shrinkMessagesForProviderPayload(3_000);

    const content = parts(history.getHistory()[0]);
    expect(textOf(content[0])).toBe(note);
    expect(textOf(content[1])).toContain("[Image omitted:");
  });

  it("never cuts the latest user message's text and elides only its older images", () => {
    const { history } = makeHistory();
    const brief = "b".repeat(20_000);
    history.setHistory([
      { role: "assistant", content: "ready" },
      {
        role: "user",
        content: [
          text(brief),
          text("- /work/in/old.png\n- /work/in/new.png"),
          image(4_000, "O"),
          image(1_500, "N")
        ]
      }
    ]);

    history.shrinkMessagesForProviderPayload(2_000);

    const content = parts(history.getHistory()[1]);
    expect(textOf(content[0])).toBe(brief);
    expect(textOf(content[2])).toContain("/work/in/old.png");
    expect(content[3]).toMatchObject({ type: "image_url" });
    expect(JSON.stringify(content[3])).toContain("NNNN");
  });

  it("cuts the longest text parts first, whole graphemes only, and keeps short parts whole", () => {
    const lone = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
    for (const limit of [5_000, 5_001]) {
      const { history } = makeHistory();
      history.setHistory([
        { role: "user", content: "summarize the log" },
        {
          role: "assistant",
          content: [text("heading"), text("\u{1F600}".repeat(20_000)), text("tail note")]
        },
        { role: "user", content: "go on" }
      ]);

      history.shrinkMessagesForProviderPayload(limit);

      const content = parts(history.getHistory()[1]);
      expect(textOf(content[0])).toBe("heading");
      expect(textOf(content[2])).toBe("tail note");
      expect(textOf(content[1])).toContain("truncated");
      expect(textOf(content[1])).not.toMatch(lone);
      expect(textOf(content[1]).length).toBeLessThanOrEqual(limit);
    }
  });

  it("still truncates a long plain text body with the suffix", () => {
    const { history } = makeHistory();
    history.setHistory([
      { role: "user", content: "read it" },
      { role: "tool", tool_call_id: "c1", content: "x".repeat(30_000) },
      { role: "user", content: "continue" }
    ]);

    history.shrinkMessagesForProviderPayload(5_000);

    const body = history.getHistory()[1]?.content as string;
    expect(body.length).toBeLessThanOrEqual(5_000);
    expect(body).toMatch(/\[… truncated [\d,]+ chars for provider payload budget\]$/);
  });

  it("restores the original messages after an unserved shrink", () => {
    const { history } = makeHistory();
    const original: ProviderMessage[] = [
      { role: "user", content: "look" },
      { role: "user", content: [text("- /work/shots/a.png"), image(200_000)] },
      { role: "assistant", content: "done" },
      { role: "user", content: "again" }
    ];
    history.setHistory([...original]);

    history.shrinkMessagesForProviderPayload(4_000);
    expect(imageCount(history.getHistory()[1])).toBe(0);
    history.addMessage({ role: "assistant", content: "appended after shrink" });

    expect(history.restoreShrunkPayloadHistory()).toBe(true);
    const restored = history.getHistory();
    expect(restored.slice(0, original.length)).toEqual(original);
    expect(imageCount(restored[1])).toBe(1);
    expect(restored.at(-1)?.content).toBe("appended after shrink");
  });

  it("changes nothing when every body and image fits", () => {
    const { history, removals } = makeHistory();
    const messages: ProviderMessage[] = [
      { role: "user", content: [text("small"), image(900)] },
      { role: "user", content: "go" }
    ];
    history.setHistory([...messages]);

    history.shrinkMessagesForProviderPayload(4_000);

    expect(history.getHistory()).toEqual(messages);
    expect(removals).toHaveLength(0);
  });
});

describe("retention keeps an active skill's body", () => {
  const body = wrapSkillBody("loom:weave", "## SKILL: Loom\nCount the warp threads first.");
  const early = (): ProviderMessage[] => [
    { role: "user", content: "Weave the runner." },
    { role: "system", content: body },
    ...Array.from({ length: 30 }, (_, i) => ({
      role: "assistant" as const,
      content: `step ${i}`
    }))
  ];

  it("re-seats the body behind the retained-history marker and the brief", () => {
    const { history } = makeHistory();
    history.setHistory(early());
    history.activeSkillIdsSource = () => new Set(["loom:weave"]);
    history.retainRecentMessagesForPayload("test", 6);
    const contents = history.getHistory().map((m) => String(m.content));
    expect(contents[1]).toBe("Weave the runner.");
    expect(contents[2]).toBe(body);
  });

  it("drops it once the skill is no longer active", () => {
    const { history } = makeHistory();
    history.setHistory(early());
    history.activeSkillIdsSource = () => new Set();
    history.retainRecentMessagesForPayload("test", 6);
    expect(history.getHistory().some((m) => String(m.content).includes("skill body"))).toBe(false);
  });
});

describe("restore after two shrinks", () => {
  it("keeps what was appended between them", () => {
    const { history } = makeHistory();
    history.setHistory([
      { role: "user", content: "summarize the recipe box" },
      { role: "assistant", content: "r".repeat(9_000) }
    ]);

    history.shrinkMessagesForProviderPayload(6_000);
    history.addMessage({ role: "user", content: "also list the desserts" });
    history.shrinkMessagesForProviderPayload(2_000);
    history.restoreShrunkPayloadHistory();

    expect(history.getHistory().map((message) => message.content)).toEqual([
      "summarize the recipe box",
      "r".repeat(9_000),
      "also list the desserts"
    ]);
  });
});
