import { describe, expect, it } from "vitest";

import { FORMAT_LINE_BOUND, formatHtml } from "./design-html-format.js";
import { latinEquivalentLength } from "../utils/text-segmentation.js";
import { parseHtmlTree, type HtmlElement } from "../utils/html-tree.js";
import { richSlideHtml } from "./fixtures/office/rich-slide.js";

const lines = (markup: string): string[] => markup.split("\n");
const squash = (markup: string): string => markup.replace(/\s+/g, "");

/** Every element with its attributes, whitespace of geometry left out: what formatting must keep. */
function elements(markup: string): string[] {
  const out: string[] = [];
  const visit = (el: HtmlElement): void => {
    for (const child of el.children) {
      if (child.kind !== "element") continue;
      const attrs = [...child.attrs].map(([key, value]) => `${key}=${squash(value)}`);
      out.push(`${child.tag} ${attrs.join(" ")}`);
      visit(child);
    }
  };
  visit(parseHtmlTree(markup));
  return out;
}

describe("formatHtml on a converted slide", () => {
  it("puts one element per line, indents children and keeps every line within the bound", async () => {
    const raw = await richSlideHtml();
    const formatted = formatHtml(raw);
    expect(lines(raw)).toHaveLength(1);
    for (const line of lines(formatted)) {
      expect(latinEquivalentLength(line)).toBeLessThanOrEqual(FORMAT_LINE_BOUND);
    }
    expect(lines(formatted).length).toBeGreaterThan(30);
    expect(formatted).toMatch(/^<section [^\n]*\n {2}<div data-name="Intro"/);
    expect(formatted).toMatch(/\n {4}<svg [^\n]*\n {6}<path d="M0 62\.99 C19\.69/);
    expect(formatted).toMatch(/\n {2}<table [^\n]*\n {4}<colgroup>\n {6}<col /);
    expect(elements(formatted)).toEqual(elements(raw));
  });

  it("wraps path data at its commands, each continuation indented under the element", async () => {
    const formatted = formatHtml(await richSlideHtml());
    const path = /<path d="M0 62\.99[\s\S]*?" style=/.exec(formatted)![0];
    const rows = lines(path);
    expect(rows.length).toBeGreaterThan(2);
    for (const row of rows.slice(1)) {
      expect(row).toMatch(/^ {10}[A-Za-z]|^ {10}[\d.]/);
    }
    expect(squash(path).replace(/\n/g, "")).toContain("M062.99C19.6912.659.06113.3978.7462.99");
  });

  it("adds no whitespace between runs, inside a text run or around the text of a pre-wrap box", async () => {
    const raw = await richSlideHtml();
    const formatted = formatHtml(raw);
    expect(formatted).not.toMatch(/<\/span>\s+<span/);
    expect(formatted).toContain("Harbor </span>");
    expect(formatted).toContain("with  two  spaces and a trailing space </p>");
    expect(formatted).toContain("> opens its second pier to night traffic </span>");
    expect(formatted).toContain(">Berth 14 — free tonight</p>");
  });

  it("is idempotent", async () => {
    const once = formatHtml(await richSlideHtml());
    expect(formatHtml(once)).toBe(once);
  });
});

describe("formatHtml rules", () => {
  it("writes the children of a collapsing block on their own lines and keeps its inline run whole", () => {
    expect(
      formatHtml(
        "<div><p>Hello <b>big</b> world</p><ul><li>One</li><li><i>a</i><i>b</i></li></ul></div>"
      )
    ).toBe(
      [
        "<div>",
        "  <p>",
        "    Hello <b>big</b> world",
        "  </p>",
        "  <ul>",
        "    <li>One</li>",
        "    <li>",
        "      <i>a</i><i>b</i>",
        "    </li>",
        "  </ul>",
        "</div>"
      ].join("\n")
    );
  });

  it("keeps a preserved-whitespace block whole, breaking only inside start tags", () => {
    const long = `<div style="white-space:pre-wrap"><p style="${"margin:0;".repeat(30)}">x</p><p>y</p></div>`;
    const formatted = formatHtml(long);
    expect(squash(formatted.replace(/\n/g, ""))).toBe(squash(long));
    expect(formatted).toContain('<div style="white-space:pre-wrap"><p');
    expect(formatted).toContain('">x</p><p>y</p></div>');
    expect(lines(formatted).every((row) => latinEquivalentLength(row) <= FORMAT_LINE_BOUND)).toBe(
      true
    );
    expect(formatHtml("<pre>a\n  b</pre>")).toBe("<pre>a\n  b</pre>");
  });

  it("puts the children of a flex box on lines even inside pre-wrap, where the box ignores the space", () => {
    expect(
      formatHtml('<div style="display:flex;white-space:pre-wrap"><p>a</p><p>b</p></div>')
    ).toBe(
      [
        '<div style="display:flex;white-space:pre-wrap">',
        "  <p>a</p>",
        "  <p>b</p>",
        "</div>"
      ].join("\n")
    );
  });

  it("breaks a style value after a declaration, never inside a string, an entity or url()", () => {
    const style = `font-family:&quot;Harbor; Text&quot;,'Odd; Name';background:url(data:image/png;base64,${"A".repeat(
      230
    )});${"color:red;".repeat(25)}`;
    const formatted = formatHtml(`<div style="${style}">x</div>`);
    expect(squash(formatted)).toBe(squash(`<div style="${style}">x</div>`));
    expect(formatted).toContain(`url(data:image/png;base64,${"A".repeat(230)})`);
    expect(formatted).toContain("&quot;Harbor; Text&quot;,'Odd; Name';");
    expect(lines(formatted).length).toBeGreaterThan(2);
  });

  it("leaves a word longer than the bound whole and breaks everything else", () => {
    const word = "W".repeat(300);
    const formatted = formatHtml(`<div><p>alpha beta ${word} gamma</p></div>`);
    expect(formatted).toContain(word);
    expect(lines(formatted).filter((row) => row.includes(word))).toHaveLength(1);
    expect(lines(formatted).at(-2)).toMatch(/gamma<\/p>$/);
  });

  it("breaks a long text at spaces of a spaced script only where whitespace collapses", () => {
    const latin = "one two three ".repeat(40).trim();
    expect(
      lines(formatHtml(`<div><p>${latin}</p></div>`)).every(
        (row) => row.length <= FORMAT_LINE_BOUND
      )
    ).toBe(true);
    const kana = "これは テスト です ".repeat(40).trim();
    expect(lines(formatHtml(`<div><p>${kana}</p></div>`))).toHaveLength(3);
    const kept = `<div style="white-space:pre-wrap"><p>${latin}</p></div>`;
    expect(lines(formatHtml(kept)).filter((row) => row.includes("one two"))).toHaveLength(1);
  });

  it("keeps the text of a data-slot element on the line of its anchor, unwrapped", () => {
    const long = "one two three ".repeat(40).trim();
    const formatted = formatHtml(
      `<table><tr><td><p style="margin:0" data-slot="t1">Hello <b>big</b> world<br>Second</p><p style="margin:0" data-slot="t2">${long}</p><p>${long}</p></td></tr></table>`
    );
    expect(formatted).toContain('data-slot="t1">Hello <b>big</b> world<br>Second');
    expect(formatted).toContain(`data-slot="t2">${long}`);
    const rows = lines(formatted).filter((row) => row.includes("one two"));
    expect(rows.filter((row) => row.includes("data-slot"))).toHaveLength(1);
    expect(rows.filter((row) => !row.includes("data-slot")).length).toBeGreaterThan(1);
    expect(
      rows
        .filter((row) => !row.includes("data-slot"))
        .every((row) => row.length <= FORMAT_LINE_BOUND)
    ).toBe(true);
    expect(formatHtml(formatted)).toBe(formatted);
  });

  it("keeps comments, raw text and an svg text element's runs as written", () => {
    const markup =
      '<?xml version="1.0"?><!-- icon --><svg viewBox="0 0 24 24"><title>A  b</title><text x="1">Hello <tspan>w</tspan> !</text><style>.a{fill:red}</style><g><path d="M0 0L1 1"/></g></svg>';
    const formatted = formatHtml(markup);
    expect(formatted).toContain('<?xml version="1.0"?>');
    expect(formatted).toContain("<!-- icon -->");
    expect(formatted).toContain("<title>A  b</title>");
    expect(formatted).toContain('<text x="1">Hello <tspan>w</tspan> !</text>');
    expect(formatted).toContain("<style>.a{fill:red}</style>");
    expect(formatted).toContain('<path d="M0 0 L1 1"/>');
    expect(squash(formatted)).toBe(squash(markup));
  });

  it("returns the same text for markup it has nothing to change in, and survives broken markup", () => {
    expect(formatHtml("")).toBe("");
    expect(formatHtml("plain")).toBe("plain");
    expect(() => formatHtml('<div style="a')).not.toThrow();
    for (const broken of ["<p>one<p>two", "<td>x</td></div></body>", "</b><i>"]) {
      expect(() => formatHtml(broken)).not.toThrow();
      expect(squash(formatHtml(broken))).toBe(squash(broken));
    }
  });
});
