import { describe, expect, it } from "vitest";
import { annotateTranscriptBlocks, hastText, type HastLike } from "./markdown-block-annotations.js";

const el = (tagName: string, children: HastLike[] = [], properties = {}): HastLike => ({
  type: "element",
  tagName,
  properties,
  children
});
const text = (value: string): HastLike => ({ type: "text", value });

describe("markdown block annotations", () => {
  it("marks section dividers only after non-heading, non-rule blocks", () => {
    const afterProse = el("h2", [text("A")]);
    const afterRule = el("h2", [text("B")]);
    const afterHeading = el("h2", [text("C")]);
    const first = el("h1", [text("Top")]);
    const root: HastLike = {
      type: "root",
      children: [
        first,
        text("\n"),
        el("p", [text("x")]),
        afterProse,
        el("hr"),
        afterRule,
        afterHeading
      ]
    };
    annotateTranscriptBlocks(root, 14);
    expect(first.properties?.dataSectionDivider).toBeUndefined();
    expect(afterProse.properties?.dataSectionDivider).toBe("true");
    expect(afterRule.properties?.dataSectionDivider).toBeUndefined();
    expect(afterHeading.properties?.dataSectionDivider).toBeUndefined();
  });

  it("numbers ordered items from start and bullets the rest", () => {
    const ol = el("ol", [el("li", [text("a")]), text("\n"), el("li", [text("b")])], { start: 3 });
    const ul = el("ul", [
      el("li", [text("x")]),
      el("li", [text("todo")], { className: ["task-list-item"] })
    ]);
    annotateTranscriptBlocks({ type: "root", children: [ol, ul] }, 14);
    const [a, , b] = ol.children!;
    expect(a!.properties?.dataMarker).toBe("3.");
    expect(b!.properties?.dataMarker).toBe("4.");
    expect(ul.children![0]!.properties?.dataMarker).toBe("•");
    expect(ul.children![1]!.properties?.dataMarker).toBeUndefined();
  });

  it("plans table columns and indexes rows and cells", () => {
    const head = el("tr", [el("th", [text("File")]), el("th", [text("Note")])]);
    const r0 = el("tr", [el("td", [text("src/a.ts")]), el("td", [text("entry")])]);
    const r1 = el("tr", [el("td", [text("src/b.ts")]), el("td", [text("util")])]);
    const table = el("table", [el("thead", [head]), el("tbody", [r0, r1])]);
    annotateTranscriptBlocks({ type: "root", children: [table] }, 14);
    expect(table.properties?.dataTemplate).toBe("minmax(88.48px, 1fr) minmax(128px, 1fr)");
    expect(head.properties?.dataRow).toBe("header");
    expect(r1.properties?.dataRow).toBe("1");
    expect(r1.properties?.dataLastRow).toBe("true");
    expect(r0.children![0]!.properties?.dataPathCol).toBe("true");
    expect(r0.children![1]!.properties?.dataLastCol).toBe("true");
    expect(hastText(r0)).toBe("src/a.tsentry");
  });
});

describe("table code-only cells", () => {
  it("flags cells whose only content is inline code", () => {
    const codeCell = el("td", [el("code", [text("1.959 → 339")])]);
    const mixed = el("td", [text("about "), el("code", [text("x")])]);
    const table = el("table", [
      el("thead", [el("tr", [el("th", [text("A")]), el("th", [text("B")])])]),
      el("tbody", [el("tr", [codeCell, mixed])])
    ]);
    annotateTranscriptBlocks({ type: "root", children: [table] }, 18);
    expect(codeCell.properties?.dataCodeOnly).toBe("true");
    expect(mixed.properties?.dataCodeOnly).toBe("false");
  });
});
