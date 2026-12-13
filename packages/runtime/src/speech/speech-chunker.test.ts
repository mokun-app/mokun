import { describe, expect, it } from "vitest";
import { createSpeechChunker, type SpeechChunk } from "./speech-chunker.js";

function run(source: string, step: number): SpeechChunk[] {
  const chunker = createSpeechChunker();
  const out: SpeechChunk[] = [];
  for (let at = 0; at < source.length; at += step)
    out.push(...chunker.push(source.slice(at, at + step)));
  out.push(...chunker.flush());
  return out;
}

function expectTiled(chunks: readonly SpeechChunk[], source: string): void {
  let end = 0;
  for (const chunk of chunks) {
    expect(chunk.start).toBe(end);
    expect(chunk.end).toBeGreaterThanOrEqual(chunk.start);
    end = chunk.end;
  }
  expect(end).toBeLessThanOrEqual(source.length);
}

/** Whether `at` lies between two words of `text` (never inside one). */
function isWordEdge(text: string, at: number): boolean {
  return at >= text.length || /\s/u.test(text[at - 1] ?? " ") || /\s/u.test(text[at] ?? " ");
}

const ENGLISH =
  "The meeting moved to Thursday. Please bring the budget sheet. We will also review the new hiring plan together, and then break for lunch.";

describe("createSpeechChunker", () => {
  it("emits the first sentence as soon as whitespace confirms its end", () => {
    const chunker = createSpeechChunker();
    expect(chunker.push("The meeting moved to Thursday.")).toEqual([]);
    const chunks = chunker.push(" Please");
    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toMatchObject({ text: "The meeting moved to Thursday.", start: 0, end: 30 });
  });

  it("gives the same text whether it arrives whole or in single characters", () => {
    const whole = run(ENGLISH, ENGLISH.length);
    const streamed = run(ENGLISH, 1);
    expect(streamed.map((chunk) => chunk.text)).toEqual(whole.map((chunk) => chunk.text));
    expectTiled(streamed, ENGLISH);
    expect(streamed.at(-1)?.end).toBe(ENGLISH.length);
  });

  it("merges short later sentences into one chunk after a quick first one", () => {
    const chunks = run(ENGLISH, 7);
    expect(chunks[0]?.text).toBe("The meeting moved to Thursday.");
    expect(chunks[1]?.text.startsWith("Please bring the budget sheet. We will also")).toBe(true);
    expect(chunks.length).toBeLessThanOrEqual(3);
  });

  it("does not split a decimal number that is still being typed", () => {
    const chunker = createSpeechChunker();
    expect(chunker.push("Version 3.")).toEqual([]);
    expect(chunker.push("5 is out now. Update")).toHaveLength(1);
  });

  it("cuts German text at sentence ends", () => {
    const text =
      "Guten Morgen zusammen. Heute besprechen wir die Quartalszahlen und den neuen Zeitplan für das Projekt. Danke!";
    const chunks = run(text, 3);
    expect(chunks[0]?.text).toBe("Guten Morgen zusammen.");
    expect(chunks.map((chunk) => chunk.text).join(" ")).toBe(text);
    expectTiled(chunks, text);
  });

  it("ends Chinese sentences at the fullwidth mark without waiting for whitespace", () => {
    const chunker = createSpeechChunker();
    const chunks = chunker.push("你好，今天天气很好。我们");
    expect(chunks.map((chunk) => chunk.text)).toEqual(["你好，今天天气很好。"]);
    expect(chunks[0]).toMatchObject({ start: 0, end: 10 });
    const rest = [...chunker.push("去公园散步吧！"), ...chunker.flush()];
    expect(rest.map((chunk) => chunk.text).join("")).toBe("我们去公园散步吧！");
  });

  it("skips fenced code but keeps the ranges contiguous across it", () => {
    const source =
      "Here is the fix.\n```ts\nconst a = 1;\n```\nThen run the tests again. All good.";
    const chunks = run(source, 4);
    const spoken = chunks.map((chunk) => chunk.text).join(" ");
    expect(spoken).toBe("Here is the fix. Then run the tests again. All good.");
    expect(spoken).not.toContain("const");
    expectTiled(chunks, source);
    expect(chunks.at(-1)?.end).toBe(source.length);
  });

  it("holds back everything inside a code fence that never closes", () => {
    const chunks = run("Try this.\n```sh\nrm -rf build.\nnpm run build. Done.", 5);
    expect(chunks.map((chunk) => chunk.text)).toEqual(["Try this."]);
  });

  it("speaks a heading or list item that has no sentence mark as its own unit", () => {
    const chunks = run(
      "# Overview\nThe plan has two steps.\n- Order the parts\n- Build the shelf\n",
      6
    );
    const spoken = chunks.map((chunk) => chunk.text).join(" ");
    expect(spoken).toBe("Overview. The plan has two steps. Order the parts. Build the shelf.");
  });

  it("waits for a first sentence of ordinary length instead of cutting it at a clause", () => {
    const chunker = createSpeechChunker();
    const text = "If the harbour office is closed on Sunday, call the night desk instead and";
    expect(chunker.push(text)).toEqual([]);
    const chunks = chunker.push(" ask for the duty officer. Thanks");
    expect(chunks.map((chunk) => chunk.text)).toEqual([
      "If the harbour office is closed on Sunday, call the night desk instead and ask for the duty officer."
    ]);
  });

  it("cuts a genuinely long first sentence at the first clause that makes a full phrase", () => {
    const chunker = createSpeechChunker();
    const text =
      "Short opening, then a long stretch of explanation that goes on and on for quite a while, with more detail still coming after it and";
    const chunks = chunker.push(text);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.text).toBe(
      "Short opening, then a long stretch of explanation that goes on and on for quite a while,"
    );
    expect(chunks[0]?.end).toBe(text.indexOf("while,") + "while,".length);
  });

  it("cuts a very long later sentence at a clause while the model is still writing it", () => {
    const chunker = createSpeechChunker();
    chunker.push("The first part is short. ");
    const later =
      "Next comes a sentence that keeps going, with a second clause that runs on and on without a stop, and a third clause that never seems to end, followed by a fourth one that adds a good deal more detail, and a fifth and";
    const chunks = chunker.push(later);
    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks.at(-1)?.text.endsWith(",")).toBe(true);
    expect(chunks.map((chunk) => chunk.text).join(" ")).not.toContain("a fifth");
  });

  it("keeps an ordinal with its date: no chunk boundary after a digit and a period", () => {
    const text =
      "Die Version 0.23.6 vom 1. Dezember bringt einen neuen Lernzyklus mit sich. Danke fürs Zuhören.";
    for (const step of [1, 5, text.length]) {
      const chunks = run(text, step);
      expect(chunks.map((chunk) => chunk.text).join(" ")).toBe(text);
      expect(chunks.some((chunk) => chunk.text.endsWith("vom 1."))).toBe(false);
      expect(chunks[0]?.text).toBe(
        "Die Version 0.23.6 vom 1. Dezember bringt einen neuen Lernzyklus mit sich."
      );
    }
  });

  it("does not end a still-growing sentence after a digit and a period", () => {
    const chunker = createSpeechChunker();
    expect(chunker.push("Das war am 1. ")).toEqual([]);
    expect(chunker.push("Dezember. Weiter")).toHaveLength(1);
  });

  it("speaks a typical German answer in few chunks that never end mid-word", () => {
    const text =
      "Kurz gesagt: ziemlich relevant — für 2026 ist der Hermes Agent einer der aktivsten Open-Source-Agenten überhaupt, mit Releases im Wochenrhythmus und derzeit Version 0.23.6 vom 1. Dezember. Was ihn wirklich unterscheidet, ist der eingebaute Lernzyklus: Er baut aus Erfahrung eigene Skills, verbessert sie im Einsatz und erinnert sich über Sitzungen hinweg, läuft dabei aber auch auf einem Fünf-Dollar-Server und ist MIT-lizenziert.";
    const chunks = run(text, 4);
    expect(chunks.length).toBeLessThanOrEqual(4);
    expectTiled(chunks, text);
    expect(chunks.at(-1)?.end).toBe(text.length);
    expect(chunks[0]?.text.startsWith("Kurz gesagt: ziemlich relevant — für 2026")).toBe(true);
    expect(chunks.map((chunk) => chunk.text).join(" ")).toBe(text);
    for (const chunk of chunks) {
      expect(chunk.text.endsWith(" ")).toBe(false);
      expect(isWordEdge(text, chunk.end)).toBe(true);
    }
  });

  it("splits a sentence longer than the engine limit between words", () => {
    const words = Array.from({ length: 90 }, (_, i) => `word${i}`).join(" ");
    const chunks = run(`${words}.`, 50);
    expect(chunks.length).toBeGreaterThan(2);
    expect(chunks.map((chunk) => chunk.text).join(" ")).toBe(`${words}.`);
    expectTiled(chunks, `${words}.`);
  });

  it("ends the pieces of a split sentence at word boundaries of the source", () => {
    const words = Array.from({ length: 90 }, (_, i) => `word${i}`).join(" ");
    const source = `**${words}.** Next one.`;
    for (const step of [3, 50]) {
      const chunks = run(source, step);
      expectTiled(chunks, source);
      for (const chunk of chunks) expect(isWordEdge(source, chunk.end)).toBe(true);
      expect(chunks.at(-1)?.end).toBe(source.length);
    }
  });

  it("keeps closing emphasis marks on the sentence they close", () => {
    const source = "**Important: read this.** Then continue with the next part of the plan.";
    const chunks = run(source, 2);
    expect(chunks[0]).toMatchObject({ text: "Important: read this.", end: 25 });
  });

  it("returns nothing for text that is only code", () => {
    expect(run("```py\nprint(1)\n```\n", 3)).toEqual([]);
  });
});
