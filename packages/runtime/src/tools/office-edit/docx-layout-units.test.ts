import { describe, expect, it } from "vitest";

import { buildDocx } from "../document-writer.js";
import type { DocxSpec } from "../document-writer-types.js";
import { docxSpecLayoutUnits, estimateHeadingPages } from "../docx-toc-plan.js";
import { scanDocxBody } from "./docx-body-scan.js";
import { docxXmlLayout } from "./docx-layout-units.js";
import { OoxmlPackage } from "./ooxml-package.js";

const LONG = "Wort ".repeat(700).trim();

async function created(spec: DocxSpec): Promise<OoxmlPackage> {
  return await OoxmlPackage.open(new Uint8Array(await buildDocx(spec)));
}

function layoutOf(pkg: OoxmlPackage, xml = pkg.text("word/document.xml")!) {
  const toc = xml.indexOf("<w:sdtContent>");
  const regions = toc < 0 ? [] : [{ start: toc, end: xml.indexOf("</w:sdtContent>") }];
  return docxXmlLayout(
    scanDocxBody(xml, pkg.text("word/styles.xml")),
    pkg.text("word/footnotes.xml"),
    regions
  );
}

describe("docxXmlLayout", () => {
  it("reads back the units create_document planned from its spec (one estimate, two inputs)", async () => {
    const spec: DocxSpec = {
      title: "Hausarbeit",
      theme: { fontSize: 12 },
      blocks: [
        { toc: { depth: 2, title: "Inhalt" } },
        { pageBreak: true },
        { heading: "Einleitung", level: 1 },
        { paragraph: LONG, footnotes: ["Quelle A, S. 3.", "Quelle B"] },
        { bullets: ["eins", "zwei zwei"] },
        { heading: "Methode", level: 2 },
        { paragraph: LONG },
        {
          table: {
            columns: ["Spalte A", "B"],
            rows: [
              ["x", "y"],
              ["lang ".repeat(30).trim(), "z"]
            ]
          }
        },
        { pageBreak: true },
        { heading: "Detail", level: 3 },
        { paragraph: "Ende." }
      ]
    };
    const layout = layoutOf(await created(spec));
    expect(layout.units).toEqual(docxSpecLayoutUnits(spec));
    expect(layout.fontSizePt).toBe(12);
    expect(layout.headings.map((heading) => [heading.text, heading.level])).toEqual([
      ["Einleitung", 1],
      ["Methode", 2],
      ["Detail", 3]
    ]);
  });

  it("counts page breaks, page-break-before and sections that start a new page", async () => {
    const pkg = await created({
      blocks: [
        { heading: "Eins", level: 1 },
        { paragraph: "Kurz." },
        { paragraph: "Davor." },
        { heading: "Zwei", level: 1 },
        { paragraph: "Text." }
      ]
    });
    const xml = pkg.text("word/document.xml")!;
    const pagesOf = (edited: string) => {
      const layout = layoutOf(pkg, edited);
      return estimateHeadingPages(layout.units, layout.fontSizePt);
    };
    const style = '<w:pStyle w:val="Heading1"/>';
    const secondHeading = xml.indexOf(style, xml.indexOf("Davor.")) + style.length;
    const davor = xml.lastIndexOf("<w:p>", xml.indexOf("Davor."));
    expect(pagesOf(xml)).toEqual([1, 1]);
    expect(
      pagesOf(
        xml.slice(0, davor) + '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' + xml.slice(davor)
      )
    ).toEqual([1, 2]);
    expect(
      pagesOf(xml.slice(0, secondHeading) + "<w:pageBreakBefore/>" + xml.slice(secondHeading))
    ).toEqual([1, 2]);
    const section = (type: string) =>
      `<w:p><w:pPr><w:sectPr>${type}<w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:pPr></w:p>`;
    expect(pagesOf(xml.slice(0, davor) + section("") + xml.slice(davor))).toEqual([1, 2]);
    // The type of a section is on the sectPr that ends it: the final one decides how the second section starts.
    const continuous = xml.replace(
      "<w:sectPr><w:pgSz",
      '<w:sectPr><w:type w:val="continuous"/><w:pgSz'
    );
    expect(pagesOf(continuous.slice(0, davor) + section("") + continuous.slice(davor))).toEqual([
      1, 1
    ]);
  });

  it("finds headings by built-in style name, so localized style ids count", async () => {
    const pkg = await created({ blocks: [{ paragraph: "Text." }] });
    const styles = pkg
      .text("word/styles.xml")!
      .replace(
        "</w:styles>",
        '<w:style w:type="paragraph" w:styleId="berschrift2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:pPr><w:pageBreakBefore/></w:pPr></w:style></w:styles>'
      );
    pkg.setText("word/styles.xml", styles);
    const xml = pkg
      .text("word/document.xml")!
      .replace(
        "<w:sectPr>",
        '<w:p><w:pPr><w:pStyle w:val="berschrift2"/></w:pPr><w:r><w:t>Ergebnisse</w:t></w:r></w:p><w:sectPr>'
      );
    const layout = layoutOf(pkg, xml);
    expect(layout.headings.map((heading) => [heading.text, heading.level])).toEqual([
      ["Ergebnisse", 2]
    ]);
    expect(estimateHeadingPages(layout.units, layout.fontSizePt)).toEqual([2]);
  });
});
