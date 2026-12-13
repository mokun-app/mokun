import { describe, expect, it } from "vitest";

import { buildDocxTocPlan } from "./docx-toc-plan.js";

describe("buildDocxTocPlan", () => {
  it("links every heading to a bookmark and keeps explicit ids", () => {
    const plan = buildDocxTocPlan(
      {
        blocks: [
          { toc: { depth: 3 } },
          { heading: "Einleitung", level: 1, id: "intro" },
          { heading: "Methode", level: 2 }
        ]
      },
      11
    );
    expect(plan.headingBookmarks.get(1)).toBe("intro");
    expect(plan.headingBookmarks.get(2)).toBe("_Toc0002");
    expect(plan.entriesByToc.get(0)).toEqual([
      { title: "Einleitung", level: 1, page: 1, href: "intro" },
      { title: "Methode", level: 2, page: 1, href: "_Toc0002" }
    ]);
  });

  it("counts explicit page breaks and filters by the TOC depth", () => {
    const plan = buildDocxTocPlan(
      {
        title: "Hausarbeit",
        blocks: [
          { toc: { depth: 1 } },
          { pageBreak: true },
          { heading: "Kapitel 1", level: 1 },
          { heading: "Unterkapitel", level: 2 },
          { pageBreak: true },
          { heading: "Kapitel 2", level: 1 }
        ]
      },
      11
    );
    expect(plan.entriesByToc.get(0)).toEqual([
      { title: "Kapitel 1", level: 1, page: 2, href: "_Toc0002" },
      { title: "Kapitel 2", level: 1, page: 3, href: "_Toc0005" }
    ]);
  });

  it("moves headings past long running text and footnotes onto later pages", () => {
    const longParagraph = "Wort ".repeat(900); // ~4,500 chars ≈ 55 lines at 11 pt
    const plan = buildDocxTocPlan(
      {
        blocks: [
          { toc: { depth: 1 } },
          { heading: "Eins", level: 1 },
          { paragraph: longParagraph, footnotes: ["Quelle A", "Quelle B"] },
          { heading: "Zwei", level: 1 },
          { paragraph: longParagraph },
          { paragraph: longParagraph },
          { heading: "Drei", level: 1 }
        ]
      },
      11
    );
    const pages = plan.entriesByToc.get(0)!.map((entry) => entry.page);
    expect(pages[0]).toBe(1);
    expect(pages[1]).toBe(2);
    expect(pages[2]).toBe(4);
  });

  it("returns no entries when the document has no TOC", () => {
    const plan = buildDocxTocPlan({ blocks: [{ heading: "Allein", level: 1 }] }, 11);
    expect(plan.entriesByToc.size).toBe(0);
    expect(plan.headingBookmarks.get(0)).toBe("_Toc0000");
  });
});
