import { describe, expect, it, vi } from "vitest";

import type { ChatCompletionChunk } from "../../provider/openai-compatible-gateway.js";
import { StreamAccumulator } from "../dialect/stream-accumulator.js";
import { StreamHandler } from "./stream-handler.js";

function reasoningChunk(reasoning: string): ChatCompletionChunk {
  return {
    choices: [{ index: 0, delta: { reasoning_content: reasoning } as any, finish_reason: null }]
  };
}

function contentChunk(content: string): ChatCompletionChunk {
  return {
    choices: [{ index: 0, delta: { content } as any, finish_reason: null }]
  };
}

describe("StreamHandler", () => {
  it("suppresses structured tool envelopes from live reasoning preview", () => {
    const events: Array<{ type: string; content?: string; reasoningContent?: string }> = [];
    const handler = new StreamHandler(
      "orch",
      { emit: (event: unknown) => events.push(event as any) } as any,
      new StreamAccumulator()
    );
    handler.suppressStructuredToolEnvelopePreview = true;

    handler.processChunk(
      reasoningChunk(
        JSON.stringify({
          reasoning: "create file",
          tool_calls: [{ tool: "workspace_create", arguments: { path: "index.html" } }],
          final_message: null
        })
      )
    );
    handler.emitContent();

    const contentEvents = events.filter((event) => event.type === "content");
    expect(contentEvents.at(-1)?.reasoningContent).toBe("");
    expect(JSON.stringify(contentEvents)).not.toContain("workspace_create");
  });

  it("keeps inline <think> markup out of the live visible stream", () => {
    const events: Array<{ type: string; content?: string; reasoningContent?: string }> = [];
    const handler = new StreamHandler(
      "orch",
      { emit: (event: unknown) => events.push(event as any) } as any,
      new StreamAccumulator()
    );

    // LM Studio dropping enable_thinking (or preserve_thinking mode) emits the
    // Qwen thinking block as literal markup inside the content channel.
    handler.processChunk(contentChunk("<think>weighing the options</think>Here is the answer."));
    handler.emitContent();

    const last = events.filter((event) => event.type === "content").at(-1);
    expect(last?.content).toBe("Here is the answer.");
    expect(last?.content).not.toContain("<think>");
    expect(last?.reasoningContent).toContain("weighing the options");
  });

  it("strips an orphaned </think> closer from the live visible stream", () => {
    const events: Array<{ type: string; content?: string; reasoningContent?: string }> = [];
    const handler = new StreamHandler(
      "orch",
      { emit: (event: unknown) => events.push(event as any) } as any,
      new StreamAccumulator()
    );

    // Hosted thinking models sometimes emit only the closer into content after
    // reasoning was already delivered on another channel.
    handler.processChunk(contentChunk("</think>Great questions. Let me answer."));
    handler.emitContent();

    const last = events.filter((event) => event.type === "content").at(-1);
    expect(last?.content).toBe("Great questions. Let me answer.");
    expect(last?.content).not.toContain("</think>");
  });

  it("hides an in-progress (unclosed) <think> block while streaming", () => {
    const events: Array<{ type: string; content?: string; reasoningContent?: string }> = [];
    const handler = new StreamHandler(
      "orch",
      { emit: (event: unknown) => events.push(event as any) } as any,
      new StreamAccumulator()
    );

    handler.processChunk(contentChunk("<think>still reasoning about"));
    handler.emitContent();

    const last = events.filter((event) => event.type === "content").at(-1);
    expect(last?.content).toBe("");
    expect(last?.reasoningContent).toContain("still reasoning about");
  });

  it("keeps Gemma's asymmetric channel tokens out of the live stream", () => {
    const events: Array<{ type: string; content?: string; reasoningContent?: string }> = [];
    const handler = new StreamHandler(
      "orch",
      { emit: (event: unknown) => events.push(event as any) } as any,
      new StreamAccumulator()
    );

    handler.processChunk(
      contentChunk("<|channel>thought\nNeed sources\n<channel|>Hier ist die Antwort.")
    );
    handler.emitContent();

    const last = events.filter((event) => event.type === "content").at(-1);
    expect(last?.content).toBe("Hier ist die Antwort.");
    expect(last?.content).not.toContain("channel");
    expect(last?.reasoningContent).toBe("Need sources");
  });

  const SPIRAL_PARA =
    "I will re-check the router config, then look at the handler, then re-check the router config again.";

  function silentHandler(acc = new StreamAccumulator()): StreamHandler {
    return new StreamHandler("orch", { emit: () => undefined } as any, acc);
  }

  it("cuts a reasoning spiral from incrementally fed paragraphs", () => {
    const acc = new StreamAccumulator();
    const handler = silentHandler(acc);
    const since = vi.spyOn(acc, "reasoningSince");
    const cuts: boolean[] = [];
    for (let i = 0; i < 3; i++) {
      for (const piece of [SPIRAL_PARA.slice(0, 40), SPIRAL_PARA.slice(40), "\n\n"]) {
        cuts.push(handler.processChunk(reasoningChunk(piece)));
      }
    }
    expect(cuts.at(-1)).toBe(true);
    expect(cuts.slice(0, -1).every((cut) => !cut)).toBe(true);
    expect(handler.isStreamCutForRepetition()).toBe(true);
    expect(handler.getRepetitionCut()).toMatchObject({
      detector: "paragraph",
      channel: "reasoning"
    });
    expect(SPIRAL_PARA.replace(/\s+/g, " ")).toContain(handler.getRepetitionCut()!.unit);
    // Each scan starts where the previous one stopped — never from offset 0 again.
    const offsets = since.mock.calls.map(([from]) => from);
    expect(offsets.length).toBeGreaterThan(1);
    expect(offsets.filter((from) => from === 0)).toHaveLength(1);
  });

  it("does not read reasoning text while the reasoning-spiral gate is off", () => {
    const acc = new StreamAccumulator();
    const handler = silentHandler(acc);
    handler.cutReasoningRepetition = false;
    const since = vi.spyOn(acc, "reasoningSince");
    for (let i = 0; i < 4; i++) {
      expect(handler.processChunk(reasoningChunk(`${SPIRAL_PARA}\n\n`))).toBe(false);
    }
    expect(since).not.toHaveBeenCalled();
  });

  it("cuts an answer-channel paragraph spiral", () => {
    const handler = silentHandler();
    const cuts = [0, 1, 2].map(() => handler.processChunk(contentChunk(`${SPIRAL_PARA}\n\n`)));
    expect(cuts).toEqual([false, false, true]);
    expect(handler.getRepetitionCut()?.channel).toBe("content");
  });

  it("does not cut repeating rows inside an in-band call block, in any dialect", () => {
    const row =
      '{"site": "erp", "product": "Software", "users": 1000, "currency": "USD", "type": "Upgrade"},\n';
    for (const [open, close] of [
      [
        "<tool_call>\n<function=run_analysis>\n<parameter=code>\nrows = [\n",
        "]\n</parameter>\n</function>\n</tool_call>"
      ],
      ['<tool_call>\n{"name":"run_analysis","arguments":{"rows":[\n', "]}}\n</tool_call>"],
      ['<invoke name="run_analysis">\n<parameter name="rows">[\n', "]</parameter>\n</invoke>"]
    ] as const) {
      const handler = silentHandler();
      const cuts = [
        handler.processChunk(contentChunk(`Ich lese die Daten ein.\n${open.slice(0, 5)}`))
      ];
      cuts.push(handler.processChunk(contentChunk(open.slice(5))));
      for (let i = 0; i < 40; i++) cuts.push(handler.processChunk(contentChunk(row)));
      cuts.push(handler.processChunk(contentChunk(close)));
      expect(cuts.some(Boolean)).toBe(false);
      expect(handler.isStreamCutForRepetition()).toBe(false);
    }
  });

  it("still cuts a prose spiral that follows a closed call block", () => {
    const handler = silentHandler();
    handler.processChunk(contentChunk('<tool_call>{"name":"a","arguments":{}}</tool_call>\n'));
    const cuts = [0, 1, 2].map(() => handler.processChunk(contentChunk(`${SPIRAL_PARA}\n\n`)));
    expect(cuts).toEqual([false, false, true]);
  });

  it("does not cut repeating rows of a call the model writes inside its reasoning", () => {
    const handler = silentHandler();
    handler.processChunk(
      reasoningChunk("Plan.\n<tool_call>\n<function=run_analysis>\n<parameter=code>\n")
    );
    for (let i = 0; i < 4; i++) {
      expect(handler.processChunk(reasoningChunk(`${SPIRAL_PARA}\n\n`))).toBe(false);
    }
  });

  describe("answer-channel periodic repetition", () => {
    function feedChunks(handler: StreamHandler, text: string): boolean {
      for (let at = 0; at < text.length; at += 37) {
        if (handler.processChunk(contentChunk(text.slice(at, at + 37)))) return true;
      }
      return false;
    }

    it("does not cut two e-mails that share a long footer", () => {
      const footer =
        "Mit freundlichen Gruessen, Beispiel Handels GmbH, Musterweg 12, 99999 Beispielstadt. " +
        "Geschaeftsfuehrung: A. Muster. Registergericht Beispielstadt HRB 0000. Diese Nachricht " +
        "ist vertraulich und nur fuer den genannten Empfaenger bestimmt; bitte loeschen Sie sie.";
      expect(footer.length).toBeGreaterThan(250);
      const mail = (body: string) => `Betreff: ${body}\n\nHallo,\n${body} Danke.\n\n${footer}\n\n`;
      const handler = silentHandler();
      const text =
        mail("Die Lieferung kommt am Dienstag und wird am Lager 4 abgeladen.") +
        mail("Die Rechnung fuer Oktober liegt im Anhang und ist in 14 Tagen faellig.");
      expect(feedChunks(handler, text)).toBe(false);
      expect(handler.getRepetitionCut()).toBeNull();
    });

    it("cuts one sentence repeated back to back", () => {
      const handler = silentHandler();
      const text = "Let me re-check the invoice totals once more. ".repeat(20);
      expect(feedChunks(handler, text)).toBe(true);
      expect(handler.getRepetitionCut()).toMatchObject({
        detector: "rolling_window",
        channel: "content"
      });
    });

    it("cuts a long paragraph repeated three times", () => {
      const para =
        "The export job reads every row of the ledger, groups the entries by cost centre, " +
        "converts each amount into the reporting currency and writes one summary line per " +
        "group into the target sheet before it starts over with the next period and so on.";
      const handler = silentHandler();
      expect(feedChunks(handler, `${para}\n\n${para}\n\n${para}\n\n`)).toBe(true);
      expect(handler.isStreamCutForRepetition()).toBe(true);
    });
  });

  describe("sentence-level repetition", () => {
    const THINGS = ["router", "cache", "parser", "scheduler", "renderer", "exporter", "indexer"];
    const ACTIONS = ["rebuilds", "validates", "flushes", "rewrites", "snapshots", "audits"];

    function sentence(i: number): string {
      return `Step ${i}: the ${THINGS[i % THINGS.length]} ${ACTIONS[(i * 5) % ACTIONS.length]} batch ${i * 7 + 3} before the next tick.`;
    }

    function forwardText(count: number): string {
      return Array.from(
        { length: count },
        (_, i) => sentence(i) + (i % 5 === 4 ? "\n\n" : " ")
      ).join("");
    }

    /** One 14-sentence cycle regrouped into paragraphs that each differ. */
    function loopText(paragraphs: number): string {
      const cycle = Array.from({ length: 14 }, (_, i) => sentence(900 + i));
      return Array.from({ length: paragraphs }, (_, p) =>
        Array.from({ length: 2 + (p % 4) }, (_, k) => cycle[(p * 3 + k * 5) % 14]!).join(" ")
      ).join("\n\n");
    }

    function feed(
      handler: StreamHandler,
      text: string,
      chunk: (piece: string) => ChatCompletionChunk
    ): number {
      for (let at = 0; at < text.length; at += 24) {
        if (handler.processChunk(chunk(text.slice(at, at + 24)))) return at + 24;
      }
      return -1;
    }

    it("cuts a reasoning loop of recombined sentences and records the detector", () => {
      const handler = silentHandler();
      const lead = forwardText(150);
      const at = feed(handler, `${lead}\n\n${loopText(300)}`, reasoningChunk);
      expect(at).toBeGreaterThan(lead.length);
      expect(handler.isStreamCutForRepetition()).toBe(true);
      expect(handler.getRepetitionCut()).toMatchObject({
        detector: "sentence",
        channel: "reasoning"
      });
      expect(handler.getRepetitionCut()!.unit).toContain("Step 9");
    });

    it("judges only reasoning by sentence: the answer channel keeps its own detectors", () => {
      const handler = silentHandler();
      feed(handler, `${forwardText(60)}\n\n${loopText(300)}`, contentChunk);
      expect(handler.getRepetitionCut()?.detector).not.toBe("sentence");
    });

    it("leaves long forward-moving reasoning alone", () => {
      const handler = silentHandler();
      expect(feed(handler, forwardText(800), reasoningChunk)).toBe(-1);
      expect(handler.isStreamCutForRepetition()).toBe(false);
    });

    it("forgets seen sentences when the next turn resets", () => {
      const acc = new StreamAccumulator();
      const handler = silentHandler(acc);
      feed(handler, `${forwardText(150)}\n\n${loopText(300)}`, reasoningChunk);
      handler.reset();
      acc.reset();
      expect(feed(handler, forwardText(150), reasoningChunk)).toBe(-1);
    });
  });
});
