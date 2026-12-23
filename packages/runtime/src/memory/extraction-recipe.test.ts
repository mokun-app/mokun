import { describe, expect, it } from "vitest";
import {
  EXTRACTION_FEW_SHOTS,
  NO_MEMORIES_TOKEN,
  isNoMemoriesReply,
  parseExtraction,
  parseExtractionLines
} from "./extraction-recipe.js";

describe("isNoMemoriesReply", () => {
  it("recognizes the explicit token", () => {
    expect(isNoMemoriesReply("NONE")).toBe(true);
    expect(isNoMemoriesReply("  none.  ")).toBe(true);
    expect(isNoMemoriesReply("**NONE**")).toBe(true);
  });

  it("treats an empty reply as nothing extracted", () => {
    expect(isNoMemoriesReply("   ")).toBe(true);
  });

  it("does not fire on a memory that merely mentions the word", () => {
    expect(isNoMemoriesReply("fact | X | none of the tests pass yet | 3")).toBe(false);
  });
});

describe("parseExtractionLines", () => {
  it("parses the pipe format", () => {
    const items = parseExtractionLines(
      "preference | Antwortsprache Deutsch | The user wants German replies. | 4",
      5
    );
    expect(items).toEqual([
      {
        category: "preference",
        topic: "Antwortsprache Deutsch",
        content: "The user wants German replies.",
        importance: 4
      }
    ]);
  });

  it("tolerates list bullets and missing importance", () => {
    const items = parseExtractionLines("- fact | Deploy target | Ships to stable-cluster.", 5);
    expect(items[0]).toEqual({
      category: "fact",
      topic: "Deploy target",
      content: "Ships to stable-cluster."
    });
  });

  it("skips half-written lines rather than storing a guess", () => {
    expect(parseExtractionLines("fact | only a topic", 5)).toEqual([]);
  });

  it("honours the item limit", () => {
    const raw = Array.from({ length: 9 }, (_, i) => `fact | t${i} | c${i} | 3`).join("\n");
    expect(parseExtractionLines(raw, 4)).toHaveLength(4);
  });

  it("clamps importance into the 1-5 range", () => {
    expect(parseExtractionLines("fact | t | c | 99", 5)[0]!.importance).toBe(5);
  });
});

describe("extraction few-shots", () => {
  it("includes a chit-chat case that maps to NONE", () => {
    expect(EXTRACTION_FEW_SHOTS).toContain(NO_MEMORIES_TOKEN);
    expect(EXTRACTION_FEW_SHOTS.toLowerCase()).toContain("morning");
  });

  it("shows no empty JSON literal — small models copy it verbatim", () => {
    expect(EXTRACTION_FEW_SHOTS).not.toContain("[]");
  });
});

describe("parseExtraction fallback", () => {
  it("still prefers valid JSON", () => {
    const items = parseExtraction(
      '[{"category":"fact","topic":"Deploy target","content":"Ships to stable-cluster.","importance":4}]'
    );
    expect(items).toHaveLength(1);
    expect(items[0]!.importance).toBe(4);
  });

  it("recovers memories from the line format when the JSON shape failed", () => {
    const items = parseExtraction(
      "preference | Antwortsprache Deutsch | The user wants German replies. | 4\nfact | Deploy target | Ships to stable-cluster. | 3"
    );
    expect(items.map((item) => item.topic)).toEqual(["Antwortsprache Deutsch", "Deploy target"]);
  });

  it("returns nothing for the explicit NONE reply", () => {
    expect(parseExtraction("NONE")).toEqual([]);
  });

  it("falls back to the fact category for an unknown one", () => {
    expect(parseExtraction("bogus | t | c | 3")[0]!.category).toBe("fact");
  });
});

describe("parseExtraction", () => {
  it("parses a clean JSON array", () => {
    const out = parseExtraction(
      '[{"category":"fact","topic":"User diet","content":"The user follows a plant-based diet."}]'
    );
    expect(out).toEqual([
      { category: "fact", topic: "User diet", content: "The user follows a plant-based diet." }
    ]);
  });

  it("tolerates fences and surrounding prose", () => {
    const out = parseExtraction(
      'Here you go:\n```json\n[{"category":"decision","topic":"Trip length","content":"The trip is 3 weeks."}]\n```'
    );
    expect(out).toHaveLength(1);
    expect(out[0]?.category).toBe("decision");
  });

  it("normalizes unknown categories to fact and caps at 5 items", () => {
    const out = parseExtraction(
      JSON.stringify([
        { category: "definitely-not-a-category", topic: "a", content: "b" },
        ...Array.from({ length: 6 }, (_, i) => ({
          category: "fact",
          topic: `t${i}`,
          content: `c${i}`
        }))
      ])
    );
    expect(out).toHaveLength(5);
    expect(out[0]?.category).toBe("fact");
  });

  it("carries importance and the episode flag through parsing", () => {
    const out = parseExtraction(
      JSON.stringify([
        { category: "fact", topic: "a", content: "b", importance: 5 },
        {
          category: "context",
          episode: true,
          topic: "Session: auth refactor",
          content: "Refactored the login flow and fixed the session bug."
        }
      ])
    );
    expect(out[0]?.importance).toBe(5);
    expect(out[0]?.episode).toBeUndefined();
    expect(out[1]?.episode).toBe(true);
  });

  it("ignores behavioural signal items in a reply", () => {
    const mixed = JSON.stringify([
      { category: "fact", topic: "db", content: "we use postgres" },
      { signal: "correction", content: "User wants shorter answers" }
    ]);
    const memories = parseExtraction(mixed);
    expect(memories).toHaveLength(1);
    expect(memories[0]?.topic).toBe("db");
  });

  it("keeps the preference category for personal facts", () => {
    const out = parseExtraction(
      JSON.stringify([
        { category: "preference", topic: "language", content: "User prefers German answers" }
      ])
    );
    expect(out[0]?.category).toBe("preference");
  });

  it("returns empty for [], NONE, prose, and malformed JSON", () => {
    expect(parseExtraction("[]")).toEqual([]);
    expect(parseExtraction("NONE")).toEqual([]);
    expect(parseExtraction("Nothing durable in this exchange.")).toEqual([]);
    expect(parseExtraction('[{"topic": "broken"')).toEqual([]);
    expect(parseExtraction('[{"topic":"no content field"}]')).toEqual([]);
  });
});

describe("length caps on extracted memories", () => {
  // A surrogate pair straddling each cap.
  const topic = `${"a".repeat(99)}\u{1F331}`;
  const content = `${"b".repeat(499)}\u{1F331}`;

  it("never cuts a character in half, in either reply format", () => {
    const lines = parseExtraction(`fact | ${topic} | ${content} | 3`);
    const json = parseExtraction(JSON.stringify([{ topic, content, category: "fact" }]));
    for (const [item] of [lines, json]) {
      expect(item!.topic).toBe("a".repeat(99));
      expect(item!.content).toBe("b".repeat(499));
    }
  });
});
