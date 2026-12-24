import { describe, expect, it } from "vitest";

import { decodeXmlEntities, escapeXml, parseXml, slideListEntries } from "./xml-lite.js";

describe("escapeXml", () => {
  it("escapes markup characters and quotes, and round-trips through decodeXmlEntities", () => {
    const text = `a & b <c> "d" 'e'`;
    expect(escapeXml(text)).toBe("a &amp; b &lt;c&gt; &quot;d&quot; 'e'");
    expect(decodeXmlEntities(escapeXml(text))).toBe(text);
  });
});

describe("escapeXml forbidden code points", () => {
  it("drops what XML 1.0 cannot carry and keeps tabs, newlines and surrogate pairs", () => {
    const text = "a\u0008b\u000Cc\u000Bd\u0000e\uFFFFf\uD800g\t\n\r\u{1F600}";
    expect(escapeXml(text)).toBe("ab\nc\ndefg\t\n\r\u{1F600}");
  });
});

describe("slideListEntries", () => {
  const wrap = (list: string, extra = ""): string =>
    `<p:presentation xmlns:p="p" xmlns:r="r"><p:sldIdLst>${list}</p:sldIdLst>${extra}</p:presentation>`;

  it("lists slide and relationship ids in order, self-closing or as open/close pairs", () => {
    const xml = wrap(
      `<p:sldId id="300" r:id="rId9"/><p:sldId id="256" r:id="rId2"></p:sldId><p:sldId id="257" r:id="rId3">\n</p:sldId>`
    );
    expect(slideListEntries(parseXml(xml))).toEqual([
      { id: "300", rId: "rId9" },
      { id: "256", rId: "rId2" },
      { id: "257", rId: "rId3" }
    ]);
  });

  it("reads the relationship id under any namespace prefix and skips the section list", () => {
    const sections =
      '<p:extLst><p:ext><p14:sectionLst><p14:section><p14:sldIdLst><p14:sldId id="256"/></p14:sldIdLst></p14:section></p14:sectionLst></p:ext></p:extLst>';
    const xml = wrap('<p:sldId id="256" rel:id="rId5"/>', sections);
    expect(slideListEntries(parseXml(xml))).toEqual([{ id: "256", rId: "rId5" }]);
  });

  it("is empty without a slide list", () => {
    expect(slideListEntries(parseXml("<p:presentation/>"))).toEqual([]);
  });
});
