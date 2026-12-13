import { describe, expect, it } from "vitest";

import { ParagraphRepeatScanner, SentenceRepeatScanner } from "./paragraph-repeat-scanner.js";

/** The pre-incremental algorithm: re-split the cumulative text every chunk. */
function referenceCutIndex(chunks: string[]): number {
  const seen = new Map<string, number>();
  let checked = 0;
  let text = "";
  for (let c = 0; c < chunks.length; c++) {
    text += chunks[c];
    const complete = text.split(/\n\n+/).slice(0, -1);
    for (let i = checked; i < complete.length; i++) {
      const para = complete[i]!.replace(/\s+/g, " ").trim();
      if (para.length >= 80) {
        const fp = para.slice(0, 320);
        const count = (seen.get(fp) ?? 0) + 1;
        seen.set(fp, count);
        if (count > 2) return c;
      }
    }
    checked = complete.length;
  }
  return -1;
}

function scannerCutIndex(chunks: string[]): number {
  const scanner = new ParagraphRepeatScanner();
  for (let c = 0; c < chunks.length; c++) {
    if (scanner.feed(chunks[c]!)) return c;
  }
  return -1;
}

function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

function chunkRandomly(text: string, random: () => number): string[] {
  const chunks: string[] = [];
  let index = 0;
  while (index < text.length) {
    const size = 1 + Math.floor(random() * 12);
    chunks.push(text.slice(index, index + size));
    index += size;
  }
  return chunks;
}

const PARA_A =
  "I need to inspect the router configuration before touching the handler code. ".repeat(2);
const PARA_B = "The test suite covers the happy path but not the error branch, so add one there.";
const PARA_C = "Short aside.";

describe("ParagraphRepeatScanner", () => {
  it("cuts on the third occurrence of a long paragraph", () => {
    const scanner = new ParagraphRepeatScanner();
    expect(scanner.feed(`${PARA_A}\n\n`)).toBe(false);
    expect(scanner.feed(`${PARA_A}\n\n`)).toBe(false);
    expect(scanner.feed(`${PARA_A}\n\n`)).toBe(true);
    expect(scanner.repeatedParagraph).toBe(PARA_A.replace(/\s+/g, " ").trim().slice(0, 320));
  });

  it("does not count the trailing incomplete paragraph", () => {
    const scanner = new ParagraphRepeatScanner();
    expect(scanner.feed(`${PARA_A}\n\n${PARA_A}\n\n${PARA_A}`)).toBe(false);
    expect(scanner.feed("\n")).toBe(false);
    expect(scanner.feed("\n")).toBe(true);
  });

  it("ignores short paragraphs and tracks fed chars", () => {
    const scanner = new ParagraphRepeatScanner();
    const text = `${PARA_C}\n\n`.repeat(10);
    expect(scanner.feed(text)).toBe(false);
    expect(scanner.fedChars).toBe(text.length);
  });

  it("matches the full re-split algorithm under arbitrary chunking", () => {
    const random = seededRandom(7);
    const pieces = [PARA_A, PARA_B, PARA_C, `  ${PARA_B}  `, `${PARA_A}\nwrapped`];
    const separators = ["\n\n", "\n\n\n", "\n", " \n\n", "\n \n", "\n\n\n\n"];
    for (let trial = 0; trial < 300; trial++) {
      let text = "";
      const paragraphs = 3 + Math.floor(random() * 10);
      for (let p = 0; p < paragraphs; p++) {
        text += pieces[Math.floor(random() * pieces.length)];
        text += separators[Math.floor(random() * separators.length)];
      }
      const chunks = chunkRandomly(text, random);
      expect(scannerCutIndex(chunks)).toBe(referenceCutIndex(chunks));
    }
  });
});

describe("RollingRepeatWindow (short phrases, no paragraph breaks)", () => {
  it("trips on a phrase loop and names the repeated tail", async () => {
    const { RollingRepeatWindow } = await import("./paragraph-repeat-scanner.js");
    const window = new RollingRepeatWindow();
    // Live eval G2-t2: "Building the chart layout... " until the output cap.
    let tripped = false;
    for (let i = 0; i < 60 && !tripped; i++) tripped = window.feed("Building the chart layout... ");
    expect(tripped).toBe(true);
    expect(window.repeatedUnit).toContain("Building the chart layout...");
  });

  it("lets reasoning quote a passage twice, and never trips on varied text", async () => {
    const { RollingRepeatWindow } = await import("./paragraph-repeat-scanner.js");
    const quoted = new RollingRepeatWindow();
    const passage =
      "Die Kosten im ersten Jahr setzen sich aus dem Jahrespreis und den einmaligen Einrichtungskosten zusammen, also 2.300 plus 400 Euro netto. ".repeat(
        2
      );
    expect(
      quoted.feed(`Erst die Angebote. ${passage}Dann das Budget prüfen und die Tabelle bauen.`)
    ).toBe(false);
    const varied = new RollingRepeatWindow();
    let tripped = false;
    for (let i = 0; i < 400 && !tripped; i++)
      tripped = varied.feed(`Schritt ${i}: prüfe Zeile ${i * 7} gegen Spalte ${i % 5}. `);
    expect(tripped).toBe(false);
  });
});

/** A function drafted three times in the thinking, revised each time, words between — the night eval 2026-10-07 cuts. */
const DRAFT = (version: number) =>
  `const id = "ORD-" + String(engine.nextOrderNumber).padStart(5, "0");\nengine.nextOrderNumber += 1;\n` +
  `for (const line of order.lines) {\n  reserveStock(engine.inventory, line.sku, line.quantity);\n}\n` +
  `const record = { id, status: "${["open", "pending", "confirmed"][version]}", total: sumLines(order.lines) };\nreturn record;\n`;

describe("drafts versus spirals in the thinking (night eval 2026-10-07)", () => {
  it("rolling window: lets a revised draft repeat with words between, cuts the same text back to back", async () => {
    const { RollingRepeatWindow } = await import("./paragraph-repeat-scanner.js");
    const drafting = new RollingRepeatWindow();
    let cut = false;
    for (let v = 0; v < 3 && !cut; v++) {
      cut = drafting.feed(
        `Let me write the function again with the fix for case ${v}.\n\n${DRAFT(v)}\n`
      );
      cut =
        cut ||
        drafting.feed(
          `Now check: does this handle the empty order? The lines loop is fine; status must change.\n`
        );
    }
    expect(cut).toBe(false);
    const spiral = new RollingRepeatWindow();
    let spiralCut = false;
    for (let i = 0; i < 8 && !spiralCut; i++) spiralCut = spiral.feed(DRAFT(0));
    expect(spiralCut).toBe(true);
  });

  it("paragraphs: the reasoning scanner counts only word-for-word repeats among the recent paragraphs", async () => {
    const { ParagraphRepeatScanner } = await import("./paragraph-repeat-scanner.js");
    const opening =
      "Let me restate the plan: read lib/store.js, convert every callback to async/await with fs/promises, keep the callback API. ";
    const revised = new ParagraphRepeatScanner({ recentParagraphs: 8 });
    const drafts = [0, 1, 2]
      .map(
        (v) =>
          `${opening}Variant ${v}: ${"wrap in a promise and call back once. ".repeat(v + 1)}\n\n`
      )
      .join("");
    expect(revised.feed(drafts)).toBe(false);
    const looping = new ParagraphRepeatScanner({ recentParagraphs: 8 });
    expect(looping.feed(`${opening}\n\nok\n\n${opening}\n\n${opening}\n\n`)).toBe(true);
    // The same paragraph three times, far apart, is a quote, not a loop.
    const spread = new ParagraphRepeatScanner({ recentParagraphs: 8 });
    const filler = Array.from(
      { length: 9 },
      (_, i) =>
        `Step ${i}: a different thought about file ${i} and its error handling path, in some more detail.`
    ).join("\n\n");
    expect(
      spread.feed(`${opening}\n\n${filler}\n\n${opening}\n\n${filler}\n\n${opening}\n\n`)
    ).toBe(false);
  });

  it("paragraphs: reasoning that quotes one function three times to compare it is not cut", async () => {
    const { ParagraphRepeatScanner } = await import("./paragraph-repeat-scanner.js");
    const fn =
      "```python\ndef parse_ranges(value: str) -> list[range]:\n    parts = [p for p in value.split(',') if p]\n    return [to_range(p) for p in parts]\n```";
    const scanner = new ParagraphRepeatScanner({ recentParagraphs: 8 });
    const text = [
      `The current helper:\n\n${fn}`,
      `It splits on commas, so a regex with a comma breaks. Compare with the caller:\n\n${fn}`,
      `Actually the caller passes the raw option string straight in:\n\n${fn}`,
      "So the fix is to split on commas outside of braces only, and keep the rest."
    ].join("\n\n");
    expect(scanner.feed(`${text}\n\n`)).toBe(false);
    // Prose that repeats word for word still trips it.
    const prose =
      "I will now read the helper again and then decide whether the split has to change at all here. ";
    const looping = new ParagraphRepeatScanner({ recentParagraphs: 8 });
    expect(looping.feed(`${prose}\n\n${fn}\n\n${prose}\n\n${prose}\n\n`)).toBe(true);
  });
});

describe("SentenceRepeatScanner", () => {
  const NOUNS = ["router", "cache", "parser", "scheduler", "renderer", "exporter", "indexer"];
  const VERBS = ["rebuilds", "validates", "flushes", "rewrites", "snapshots", "audits"];

  /** A distinct, invented sentence per index (long enough to count). */
  function sentence(i: number): string {
    const noun = NOUNS[i % NOUNS.length]!;
    const verb = VERBS[(i * 5) % VERBS.length]!;
    return `Step ${i}: the ${noun} ${verb} the pending batch number ${i * 7 + 3} before the next tick.`;
  }

  /** Reasoning that moves forward: every sentence is new, a few are revisited. */
  function healthyReasoning(count: number): string {
    const parts: string[] = [];
    for (let i = 0; i < count; i++) {
      parts.push(sentence(i));
      if (i % 9 === 8) parts.push(sentence(i - 4));
      if (i % 5 === 4) parts.push("\n\n");
    }
    return parts.join(" ");
  }

  /** The same 14 sentences recombined into paragraphs that each differ. */
  function recombinedLoop(paragraphs: number): string {
    const cycle = Array.from({ length: 14 }, (_, i) => sentence(1_000 + i));
    const out: string[] = [];
    for (let p = 0; p < paragraphs; p++) {
      const size = 2 + (p % 4);
      const picked = Array.from({ length: size }, (_, k) => cycle[(p * 3 + k * 5) % cycle.length]!);
      out.push(picked.join(" "));
    }
    return out.join("\n\n");
  }

  function cutOffset(text: string, scanner = new SentenceRepeatScanner(), step = 37): number {
    for (let i = 0; i < text.length; i += step) {
      if (scanner.feed(text.slice(i, i + step))) return i + step;
    }
    return -1;
  }

  it("cuts sentences recombined into paragraphs that the paragraph scanner never matches", () => {
    const text = `${healthyReasoning(120)}\n\n${recombinedLoop(200)}`;
    const paragraphs = new ParagraphRepeatScanner({ recentParagraphs: 8 });
    expect(paragraphs.feed(text)).toBe(false);
    const scanner = new SentenceRepeatScanner();
    const at = cutOffset(text, scanner);
    expect(at).toBeGreaterThan(healthyReasoning(120).length);
    expect(at).toBeLessThan(healthyReasoning(120).length + 8_000);
    expect(text).toContain(scanner.repeatedSentence!);
  });

  it("does not cut long reasoning that revisits earlier sentences now and then", () => {
    expect(cutOffset(healthyReasoning(1_500))).toBe(-1);
  });

  it("ignores filler sentences shorter than the length floor", () => {
    const filler = Array.from({ length: 300 }, () => "Wait. Hmm. Let me check.").join(" ");
    expect(cutOffset(filler)).toBe(-1);
  });

  it("cuts at the same sentence whatever the chunking", () => {
    const text = `${healthyReasoning(60)} ${recombinedLoop(120)}`;
    const steps = [1, 7, 64];
    const offsets = steps.map((step) => cutOffset(text, new SentenceRepeatScanner(), step));
    expect(offsets.every((at) => at > 0)).toBe(true);
    // A chunk is fed whole, so the offsets differ by less than the largest chunk.
    expect(Math.max(...offsets) - Math.min(...offsets)).toBeLessThan(Math.max(...steps));
  });

  it("splits an unspaced-script text on its fullwidth stops", () => {
    const cycle = Array.from(
      { length: 10 },
      (_, i) => `第${i}段階では設定ファイルを読み込んでから検証結果を保存します。`
    );
    const text = Array.from(
      { length: 80 },
      (_, p) => cycle[(p * 3) % 10]! + cycle[(p * 7 + 1) % 10]!
    ).join("\n");
    expect(cutOffset(text, new SentenceRepeatScanner())).toBeGreaterThan(0);
  });

  it("drops a pending run with no sentence end instead of growing without bound", () => {
    const scanner = new SentenceRepeatScanner();
    for (let i = 0; i < 200; i++) expect(scanner.feed("a|b|c|d ".repeat(20))).toBe(false);
    expect(scanner.feed(`${sentence(1)} `)).toBe(false);
  });

  describe("paragraph floor in Latin equivalents", () => {
    // Each paragraph is about 40 UTF-16 units (below the 80 floor by raw
    // length) but 80+ Latin equivalents in the dense scripts; the Latin one is
    // long enough as is.
    const PARAGRAPHS = {
      latin:
        "The loop keeps replanning the same step without running anything at all, again and again.",
      cjk: "我再次检查同一个文件并重新规划同一个步骤，但是仍然没有运行任何工具来验证结果是否正确。",
      cyrillic:
        "Я снова проверяю тот же файл и заново планирую тот же шаг, не запуская ни одного инструмента."
    } as const;

    it.each(Object.entries(PARAGRAPHS))("trips on a repeated paragraph (%s)", (_script, para) => {
      const scanner = new ParagraphRepeatScanner();
      const fed = [1, 2, 3].map(() => scanner.feed(`${para}\n\n`));
      expect(fed).toEqual([false, false, true]);
      expect(scanner.repeatedParagraph).toBe(para);
    });

    it("never splits a character when it cuts the fingerprint", () => {
      const scanner = new ParagraphRepeatScanner();
      const para = "𠮷".repeat(200);
      for (let i = 0; i < 3; i++) scanner.feed(`${para}\n\n`);
      expect(scanner.repeatedParagraph).toBeDefined();
      expect([...scanner.repeatedParagraph!].every((char) => char === "𠮷")).toBe(true);
    });
  });
});
