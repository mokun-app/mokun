import { describe, expect, it } from "vitest";
import {
  countSearchMatchLines,
  searchErrorLine,
  extractResultPath,
  extractWrittenFiles,
  widgetDetailPhraseFromOutput
} from "./result-evidence.js";

describe("result-evidence", () => {
  it("extracts resolved path from JSON tool results", () => {
    expect(
      extractResultPath(JSON.stringify({ success: true, path: "artifacts/demo/index.html" }))
    ).toBe("artifacts/demo/index.html");
    expect(
      extractResultPath(
        JSON.stringify({
          success: true,
          results: [{ path: "src/a.ts" }, { path: "src/b.ts" }]
        })
      )
    ).toBe("src/a.ts");
    expect(extractResultPath('{"path":"src/a.ts"}\n\n[Project hook context]\nchecked')).toBe(
      "src/a.ts"
    );
    expect(extractResultPath("plain text")).toBeUndefined();
  });

  it("counts capped widget items from the normalized payload", () => {
    expect(
      widgetDetailPhraseFromOutput(
        JSON.stringify({
          inlineWidget: {
            kind: "checklist",
            title: "T",
            items: Array.from({ length: 12 }, (_, i) => ({ title: `i${i}` }))
          }
        })
      )
    ).toEqual({ key: "summary.items", args: { count: 12 } });
    expect(widgetDetailPhraseFromOutput(JSON.stringify({ success: false }))).toBeUndefined();
  });

  it("counts ripgrep match lines, not context or hint prose", () => {
    const body = [
      "src/a.ts:10:match here",
      "src/a.ts-9-context above",
      "src/a.ts-11-context below",
      "--",
      "src/b.ts:3:second match"
    ].join("\n");
    expect(countSearchMatchLines(body)).toBe(2);

    const withHints = [
      "Defined in:",
      "  src/a.ts:10 (function)",
      "",
      "Other matches:",
      "src/a.ts:10:match here",
      "src/a.ts-9-ctx",
      "src/b.ts:3:second"
    ].join("\n");
    expect(countSearchMatchLines(withHints)).toBe(2);

    expect(countSearchMatchLines("(no matches)")).toBe(0);
    expect(
      countSearchMatchLines("(search error: timed out after 10s — narrow path)")
    ).toBeUndefined();
    expect(searchErrorLine("(search error: timed out after 10s)\n\nDocument matches (1)")).toBe(
      "(search error: timed out after 10s)"
    );
    expect(searchErrorLine("src/a.ts\n(search error: x)")).toBeUndefined();
  });

  it("never counts an appended harness note as a hit", () => {
    // Verbatim body from a 17-PDF chat: it rendered as "Search 2 hits".
    const noMatchWithNote =
      '(no matches)\n[No exact match — the words may not appear literally. For a topic, synonyms or another language (a German question over English files) use search_project_knowledge {"query": …}.]';
    expect(countSearchMatchLines(noMatchWithNote)).toBe(0);
    expect(countSearchMatchLines("notes/[draft].md\nsrc/b.ts")).toBe(2);
  });

  it("hides only the intermediate files an active skill declared", () => {
    const output = JSON.stringify({
      success: true,
      writtenPaths: [
        "skill_output/deck.html",
        "skill_output/build-deck.html",
        "skill_output/deck.preview-1.png",
        "skill_output/tmp/scratch.pdf",
        "skill_output/.cache.png",
        "skill_output/deck.spec.json"
      ]
    });
    expect(extractWrittenFiles(output, ["build-*", "*.preview-*"])).toEqual([
      "skill_output/deck.html"
    ]);
    expect(extractWrittenFiles(output)).toEqual([
      "skill_output/deck.html",
      "skill_output/build-deck.html",
      "skill_output/deck.preview-1.png"
    ]);
  });
});
