import { describe, expect, it } from "vitest";
import { fitSnapshot, parseAriaLine } from "./browser-pane-snapshot.js";

const SMALL = `- generic [active] [ref=e1]:
  - link "Docs" [ref=e2] [cursor=pointer]:
    - /url: /docs
  - button "Save" [ref=e3]`;

function bigPage(rows: number): string {
  const lines = [
    "- generic [active] [ref=e1]:",
    "  - navigation [ref=e2]:",
    '    - link "Home" [ref=e3]:'
  ];
  lines.push("  - main [ref=e4]:", '    - heading "Report" [level=1] [ref=e5]');
  for (let index = 0; index < rows; index += 1) {
    lines.push(
      `    - paragraph [ref=e${10 + index}]: Invented sentence number ${index} about nothing.`
    );
  }
  lines.push('    - button "Export" [ref=e900]');
  return lines.join("\n");
}

describe("fitSnapshot", () => {
  it("returns a tree within the budget whole, minus the pointer flags", () => {
    const fitted = fitSnapshot(SMALL, 6_000);
    expect(fitted.truncated).toBe(false);
    expect(fitted.snapshot).toContain('link "Docs" [ref=e2]:');
    expect(fitted.snapshot).not.toContain("cursor=pointer");
  });

  it("shrinks an oversized tree to its interactive elements, headings and regions", () => {
    const fitted = fitSnapshot(bigPage(400), 2_000);
    expect(fitted.truncated).toBe(true);
    expect(fitted.snapshot).toMatch(
      /^\[over the 2000-char cap: interactive elements and headings only/
    );
    expect(fitted.snapshot).toContain('button "Export" [ref=e900]');
    expect(fitted.snapshot).toContain('heading "Report" [level=1] [ref=e5]');
    expect(fitted.snapshot).toContain("main [ref=e4]");
    expect(fitted.snapshot).not.toContain("Invented sentence");
    expect(fitted.snapshot).toContain("regions: navigation [e2], main [e4]");
  });

  it("caps what is still too large and says how to narrow it", () => {
    const links = Array.from(
      { length: 600 },
      (_, index) => `  - link "Item ${index}" [ref=e${index + 2}]`
    );
    const fitted = fitSnapshot(["- main [ref=e1]:", ...links].join("\n"), 1_000);
    expect(fitted.truncated).toBe(true);
    expect(fitted.snapshot).toMatch(
      /… \[truncated at 1000 chars — scope it with ref, selector or role\+name/
    );
  });

  it("answers an empty tree", () => {
    expect(fitSnapshot("  ", 1_000)).toEqual({ snapshot: "(empty page)", truncated: false });
  });
});

describe("parseAriaLine", () => {
  it("reads depth, role, decoded name, ref and inline text of one node line", () => {
    expect(parseAriaLine('    - link "Say \\"hi\\"" [ref=e7] [cursor=pointer]: Docs home')).toEqual(
      {
        depth: 4,
        role: "link",
        rawName: '"Say \\"hi\\""',
        name: 'Say "hi"',
        ref: "e7",
        inline: "Docs home"
      }
    );
  });

  it("reads ref-less, nameless and attribute lines and rejects prose", () => {
    expect(parseAriaLine("- generic [active]:")).toMatchObject({ role: "generic", name: "" });
    expect(parseAriaLine("- generic [active]:")?.ref).toBeUndefined();
    expect(parseAriaLine("  - /url: /docs")).toMatchObject({ role: "/url", inline: "/docs" });
    expect(parseAriaLine("not a node line")).toBeUndefined();
  });
});
