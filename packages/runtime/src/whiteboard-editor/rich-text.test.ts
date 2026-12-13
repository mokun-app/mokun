// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { htmlToRich, richToHtml, sameRich } from "./rich-text.js";

function parse(html: string) {
  const root = document.createElement("div");
  root.innerHTML = html;
  return htmlToRich(root);
}

describe("rich text round trip", () => {
  it("writes marks as tags and reads them back as ranges", () => {
    const content = {
      text: "Ship the release",
      marks: [
        { start: 0, end: 4, mark: "bold" as const },
        { start: 9, end: 16, mark: "italic" as const }
      ]
    };
    const html = richToHtml(content);
    expect(html).toBe("<b>Ship</b> the <i>release</i>");
    expect(sameRich(content, parse(html))).toBe(true);
  });

  it("reads what browsers write: tags, inline styles, div lines, nbsp", () => {
    const read = parse(
      'One <strong>two</strong><div>three&nbsp;<span style="font-style: italic">four</span></div>'
    );
    expect(read.text).toBe("One two\nthree four");
    expect(read.marks).toEqual([
      { start: 4, end: 7, mark: "bold" },
      { start: 14, end: 18, mark: "italic" }
    ]);
  });

  it("merges adjacent runs and keeps only https links", () => {
    expect(parse("<b>ab</b><b>cd</b>").marks).toEqual([{ start: 0, end: 4, mark: "bold" }]);
    expect(parse('<a href="https://x.dev">x</a><a href="javascript:alert(1)">y</a>').marks).toEqual(
      [{ start: 0, end: 1, mark: "link", href: "https://x.dev" }]
    );
  });

  it("keeps line breaks and escapes text", () => {
    expect(richToHtml("a < b\nc")).toBe("a &lt; b<br>c");
    expect(parse("a<br>b<br><br>").text).toBe("a\nb\n");
  });
});
