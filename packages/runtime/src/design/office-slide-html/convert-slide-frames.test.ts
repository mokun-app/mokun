import { describe, expect, it } from "vitest";

import { frame, para, type DeckSpec } from "../fixtures/office/build-slide-deck.js";
import { convertDeck as convert } from "../fixtures/office/convert-slide.js";
import { probe } from "../fixtures/office/slide-probe.js";
const TABLE_URI = "http://schemas.openxmlformats.org/drawingml/2006/table";
const A = "http://schemas.openxmlformats.org/drawingml/2006/main";

const cell = (text: string, tcPr = "<a:tcPr/>", attrs = ""): string =>
  `<a:tc${attrs}><a:txBody><a:bodyPr/><a:lstStyle/>${para(text)}</a:txBody>${tcPr}</a:tc>`;

const STYLES = `<a:tblStyleLst xmlns:a="${A}" def="{HARBOR}"><a:tblStyle styleId="{HARBOR}" styleName="Harbor Grid"><a:wholeTbl><a:tcTxStyle><a:fontRef idx="minor"/><a:schemeClr val="dk1"/></a:tcTxStyle><a:tcStyle><a:tcBdr><a:insideH><a:ln w="12700"><a:solidFill><a:schemeClr val="accent2"/></a:solidFill></a:ln></a:insideH></a:tcBdr><a:fill><a:solidFill><a:schemeClr val="lt2"/></a:solidFill></a:fill></a:tcStyle></a:wholeTbl><a:band2H><a:tcStyle><a:tcBdr/><a:fill><a:solidFill><a:schemeClr val="lt1"/></a:solidFill></a:fill></a:tcStyle></a:band2H><a:firstRow><a:tcTxStyle b="on"><a:fontRef idx="minor"/><a:schemeClr val="lt1"/></a:tcTxStyle><a:tcStyle><a:tcBdr/><a:fill><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></a:fill></a:tcStyle></a:firstRow></a:tblStyle></a:tblStyleLst>`;

const grid = (flags: string, rows: string, styleId = "{HARBOR}"): string =>
  `<a:tbl><a:tblPr ${flags}><a:tableStyleId>${styleId}</a:tableStyleId></a:tblPr><a:tblGrid><a:gridCol w="2000000"/><a:gridCol w="3000000"/></a:tblGrid>${rows}</a:tbl>`;

describe("convertSlideToHtml: tables", () => {
  const spec = (table: string, withStyles = true): DeckSpec => ({
    layouts: [{ name: "L" }],
    parts: withStyles ? { "ppt/tableStyles.xml": STYLES } : {},
    presentationRels: withStyles ? [["rId50", "tableStyles", "tableStyles.xml"]] : [],
    slides: [
      {
        layout: 1,
        shapes: frame(
          "Figures",
          { x: 1_000_000, y: 1_000_000, cx: 5_000_000, cy: 1_200_000 },
          TABLE_URI,
          table
        )
      }
    ]
  });
  const rows =
    `<a:tr h="400000">${cell("Region")}${cell("Total")}</a:tr>` +
    `<a:tr h="400000">${cell("North")}${cell("12")}</a:tr>` +
    `<a:tr h="400000">${cell("South", '<a:tcPr marL="0" anchor="ctr"><a:lnB w="19050"><a:solidFill><a:srgbClr val="B3261E"/></a:solidFill></a:lnB><a:solidFill><a:srgbClr val="F2C14E"/></a:solidFill></a:tcPr>')}${cell("7")}</a:tr>`;

  it("writes the grid as columns and rows in pixels", async () => {
    const { html } = await convert(spec(grid('firstRow="1" bandRow="1"', rows)));
    const table = probe(html, "Figures");
    expect([table.px("left"), table.px("top"), table.px("width")]).toEqual([157.48, 157.48, 787.4]);
    expect(table.inner).toContain('<col style="width:314.96px"><col style="width:472.44px">');
    expect(table.inner.match(/<tr style="height:62.99px">/g)).toHaveLength(3);
    expect(table.inner.match(/<td /g)).toHaveLength(6);
  });

  it("applies the table style to the header row, banding and inner lines", async () => {
    const { html } = await convert(spec(grid('firstRow="1" bandRow="1"', rows)));
    const [header, north, south] = probe(html, "Figures").inner.split("</tr>");
    expect(header).toContain("background:var(--accent)");
    expect(header).toContain("font-weight:700");
    expect(header).toContain("color:#ffffff");
    expect(north).toContain("background:#edf1f5");
    expect(north).toContain("border-top:2px solid #1c7c7d");
    // the first data row is band 1, the second band 2 (lt1)
    expect(south).toContain("border-top:2px solid #1c7c7d");
  });

  it("lets a cell's own fill, margin, anchor and edge line win over the style", async () => {
    const { html } = await convert(spec(grid('firstRow="1" bandRow="1"', rows)));
    const south = probe(html, "Figures").inner.split("</tr>")[2]!;
    expect(south).toContain("padding:7.2px 14.4px 7.2px 0px");
    expect(south).toContain("vertical-align:middle");
    expect(south).toContain("background:#f2c14e");
    expect(south).toContain("border-bottom:3px solid #b3261e");
  });

  it("keeps spans and skips merged cells", async () => {
    const merged = `<a:tr h="400000">${cell("Wide", "<a:tcPr/>", ' gridSpan="2"')}<a:tc hMerge="1"><a:txBody><a:bodyPr/><a:lstStyle/><a:p/></a:txBody><a:tcPr/></a:tc></a:tr>`;
    const { html } = await convert(spec(grid('firstRow="1"', merged)));
    const table = probe(html, "Figures").inner;
    expect(table.match(/<td/g)).toHaveLength(1);
    expect(table).toContain('<td colspan="2"');
  });

  it("names a style the package does not hold", async () => {
    const { notes } = await convert(spec(grid('firstRow="1"', rows, "{MISSING}")));
    expect(notes).toEqual([
      "table-style-missing: the style is not in the package, cells keep their own paint only"
    ]);
  });
});

describe("convertSlideToHtml: table style lines", () => {
  const line = (side: string, inner: string) => `<a:${side}>${inner}</a:${side}>`;
  const accent = (w = 12700) =>
    `<a:ln w="${w}" cmpd="sng"><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></a:ln>`;
  const none = "<a:ln><a:noFill/></a:ln>";
  const lnRef = (idx: number, color = "accent1") =>
    `<a:lnRef idx="${idx}"><a:schemeClr val="${color}"/></a:lnRef>`;
  const styleXml = (parts: string) =>
    `<a:tblStyleLst xmlns:a="${A}" def="{S}"><a:tblStyle styleId="{S}" styleName="Harbor Lines">${parts}</a:tblStyle></a:tblStyleLst>`;
  const fill = (color: string) =>
    `<a:fill><a:solidFill><a:schemeClr val="${color}"/></a:solidFill></a:fill>`;
  const part = (name: string, borders: string, extra = "") =>
    `<a:${name}><a:tcStyle><a:tcBdr>${borders}</a:tcBdr>${extra || "<a:fill><a:noFill/></a:fill>"}</a:tcStyle></a:${name}>`;

  const table = (cells: string[][], flags = 'firstRow="1" bandRow="1"') =>
    `<a:tbl><a:tblPr ${flags}><a:tableStyleId>{S}</a:tableStyleId></a:tblPr><a:tblGrid><a:gridCol w="2000000"/></a:tblGrid>${cells
      .map((row) => `<a:tr h="400000">${row.join("")}</a:tr>`)
      .join("")}</a:tbl>`;
  const run = async (styles: string, tbl: string) => {
    const { html } = await convert({
      layouts: [{ name: "L" }],
      parts: { "ppt/tableStyles.xml": styles },
      presentationRels: [["rId50", "tableStyles", "tableStyles.xml"]],
      slides: [
        {
          layout: 1,
          shapes: frame("Grid", { x: 0, y: 0, cx: 2_000_000, cy: 1_200_000 }, TABLE_URI, tbl)
        }
      ]
    });
    return probe(html, "Grid").inner.split("</tr>");
  };
  const body = [[cell("Head")], [cell("One")], [cell("Two")]];

  it("draws the whole-table part's outer and inner horizontal lines in the style's color and leaves the inner vertical ones out", async () => {
    const wholeTbl = part(
      "wholeTbl",
      line("left", accent()) +
        line("right", accent()) +
        line("top", accent()) +
        line("bottom", accent()) +
        line("insideH", accent()) +
        line("insideV", none)
    );
    const rows = await run(styleXml(wholeTbl), table(body));
    expect(rows[0]).toContain("border-top:2px solid var(--accent)");
    expect(rows[0]).toContain("border-bottom:2px solid var(--accent)");
    expect(rows[1]).toContain("border-bottom:2px solid var(--accent)");
    expect(rows[2]).toContain("border-bottom:2px solid var(--accent)");
  });

  it("gives a banded row the top and bottom its band part states, which are the row's own edges", async () => {
    const styles = styleXml(
      part("wholeTbl", line("insideH", none)) +
        part("band1H", line("top", accent(25400)) + line("bottom", accent(25400)), fill("lt2")) +
        part("firstRow", line("bottom", accent()), fill("accent1"))
    );
    const rows = await run(
      styles,
      table([[cell("Head")], [cell("One")], [cell("Two")], [cell("Three")]])
    );
    // band 1 is the first row under the header and then every other one; under the
    // header its top is the header's own bottom line, the stronger source
    expect(rows[1]).toContain("border-top:2px solid var(--accent)");
    expect(rows[1]).toContain("border-bottom:4px solid var(--accent)");
    expect(rows[3]).toContain("border-top:4px solid var(--accent)");
    expect(rows[3]).toContain("border-bottom:4px solid var(--accent)");
    // band 2 states nothing; its edges are the neighbors' lines
    expect(rows[2]).toContain("border-top:4px solid var(--accent)");
    expect(rows[2]).toContain("border-bottom:4px solid var(--accent)");
  });

  it("resolves a line reference through the theme's line styles with the reference color as phClr", async () => {
    const wholeTbl = part(
      "wholeTbl",
      line("insideH", lnRef(2, "accent2")) + line("bottom", lnRef(1, "accent1"))
    );
    const rows = await run(styleXml(wholeTbl), table(body, 'firstRow="1"'));
    // the sample theme's second line style is 25400 EMU wide, its first 9525
    expect(rows[0]).toContain("border-bottom:4px solid #1c7c7d");
    expect(rows[2]).toContain("border-bottom:1.5px solid var(--accent)");
  });

  it("lets the header row's bottom line beat the whole-table line it shares an edge with", async () => {
    const styles = styleXml(
      part("wholeTbl", line("insideH", accent(6350))) +
        part("firstRow", line("bottom", accent(38100)), fill("accent1"))
    );
    const rows = await run(styles, table(body, 'firstRow="1"'));
    expect(rows[0]).toContain("border-bottom:6px solid var(--accent)");
    expect(rows[1]).toContain("border-top:6px solid var(--accent)");
    expect(rows[1]).toContain("border-bottom:1px solid var(--accent)");
  });

  it("lets a cell's own line beat the style, on both cells that share the edge, and ignores a line that states no fill", async () => {
    const styles = styleXml(part("wholeTbl", line("insideH", accent())));
    const red = '<a:solidFill><a:srgbClr val="B3261E"/></a:solidFill>';
    const rows = await run(
      styles,
      table(
        [
          [cell("Head", `<a:tcPr><a:lnB w="25400">${red}</a:lnB></a:tcPr>`)],
          [cell("One")],
          [cell("Two", '<a:tcPr><a:lnT w="38100"/></a:tcPr>')]
        ],
        ""
      )
    );
    expect(rows[0]).toContain("border-bottom:4px solid #b3261e");
    expect(rows[1]).toContain("border-top:4px solid #b3261e");
    // the line element without a fill leaves the style's line (and its width) alone
    expect(rows[1]).toContain("border-bottom:2px solid var(--accent)");
    expect(rows[2]).toContain("border-top:2px solid var(--accent)");
  });
});
