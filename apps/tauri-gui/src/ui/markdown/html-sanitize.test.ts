// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { sanitizeDocumentHtml, sanitizeMathHtml, sanitizeSvg } from "./html-sanitize.js";

describe("html-sanitize", () => {
  it("keeps diagram shapes and drops scripts, handlers, and foreign content", () => {
    const clean = sanitizeSvg(
      '<svg xmlns="http://www.w3.org/2000/svg"><g><rect width="10" height="10"/></g></svg>'
    );
    expect(clean).toContain("<rect");
    expect(
      sanitizeSvg('<svg><script>alert(1)</script><g onload="x()"><rect width="1"/></g></svg>')
    ).not.toMatch(/script|onload/);
    expect(
      sanitizeSvg(
        '<svg><foreignObject><body xmlns="http://www.w3.org/1999/xhtml">x</body></foreignObject></svg>'
      )
    ).not.toContain("foreignObject");
  });

  it("keeps a diagram's style element but strips what its CSS could fetch", () => {
    const clean = sanitizeSvg(
      '<svg><style>@import url(https://example.test/a.css);#d .node{fill:#fff;filter:url(#shadow)}.x{background:url(https://example.test/t.png)}</style><g class="node"/></svg>'
    );
    expect(clean).toContain("<style>");
    expect(clean).toContain("#d .node{fill:#fff;filter:url(#shadow)}");
    expect(clean).not.toContain("@import");
    expect(clean).not.toContain("example.test");
  });

  it("keeps math markup and drops event attributes", () => {
    const clean = sanitizeMathHtml('<span class="katex"><span class="mord">x</span></span>');
    expect(clean).toContain("katex");
    expect(sanitizeMathHtml('<span class="katex" onclick="evil()">x</span>')).not.toContain(
      "onclick"
    );
    expect(sanitizeSvg("")).toBe("");
    expect(sanitizeMathHtml("")).toBe("");
  });

  it("sanitizes document HTML for sandboxed previews", () => {
    const clean = sanitizeDocumentHtml(
      '<div class="card"><script>alert(1)</script><p onclick="x">Hi</p></div>'
    );
    expect(clean).toContain("Hi");
    expect(clean).not.toContain("script");
    expect(clean).not.toContain("onclick");
  });
});
