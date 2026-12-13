import { describe, expect, it } from "vitest";

import { buildDocx } from "../document-writer.js";
import type { DocxSpec } from "../document-writer-types.js";
import { docxHeadingTexts, refreshTocAfterHeadingEdit } from "./docx-toc-refresh.js";
import { OoxmlPackage } from "./ooxml-package.js";

const DOCUMENT = "word/document.xml";
const LONG = "Wort ".repeat(700).trim();
const THESIS: DocxSpec = {
  title: "Hausarbeit",
  blocks: [
    { toc: { depth: 2, title: "Inhalt" } },
    { pageBreak: true },
    { heading: "Einleitung", level: 1 },
    { paragraph: LONG, footnotes: ["Quelle A, S. 3."] },
    { heading: "Methode", level: 2 },
    { paragraph: LONG },
    { heading: "Fazit", level: 1 },
    { paragraph: "Ende." }
  ]
};

async function created(spec: DocxSpec = THESIS): Promise<OoxmlPackage> {
  return await OoxmlPackage.open(new Uint8Array(await buildDocx(spec)));
}

const xmlOf = (pkg: OoxmlPackage) => pkg.text(DOCUMENT)!;
const instruction = (xml: string) => /<w:instrText[^>]*>\s*TOC[^<]*<\/w:instrText>/.exec(xml)?.[0];

function tocEntries(xml: string): Array<{ anchor: string; title: string; page: string }> {
  const toc = xml.slice(xml.indexOf("<w:sdtContent>"), xml.indexOf("</w:sdtContent>"));
  return [
    ...toc.matchAll(
      /<w:hyperlink\b[^>]*w:anchor="([^"]+)"[^>]*>[\s\S]*?<w:t[^>]*>([^<]*)<\/w:t><w:tab\/><w:t[^>]*>(\d*)<\/w:t>/g
    )
  ].map((match) => ({ anchor: match[1]!, title: match[2]!, page: match[3]! }));
}

/** A heading paragraph appended the way edit_document's append_section writes it. */
function appendHeading(pkg: OoxmlPackage, text: string): void {
  const xml = xmlOf(pkg);
  const at = xml.lastIndexOf("<w:sectPr");
  pkg.setText(
    DOCUMENT,
    `${xml.slice(0, at)}<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>${xml.slice(at)}`
  );
}

function replaceAll(pkg: OoxmlPackage, find: string, replace: string): void {
  pkg.setText(DOCUMENT, xmlOf(pkg).split(`>${find}<`).join(`>${replace}<`));
}

/** An edit, then the refresh edit_document runs after it. */
async function editThenRefresh(pkg: OoxmlPackage, edit: (pkg: OoxmlPackage) => void) {
  const before = docxHeadingTexts(pkg);
  edit(pkg);
  return await refreshTocAfterHeadingEdit(pkg, before);
}

describe("refreshTocAfterHeadingEdit", () => {
  it("lists an appended heading with a link to its new bookmark and keeps the field code", async () => {
    const pkg = await created();
    const code = instruction(xmlOf(pkg));
    const result = await editThenRefresh(pkg, (p) => appendHeading(p, "Ausblick"));
    const xml = xmlOf(pkg);
    expect(result?.note).toBe(
      "Table of contents updated (4 entries; page numbers estimated — Word's Update Field recomputes them exactly)."
    );
    expect(tocEntries(xml).map((entry) => [entry.title, entry.anchor])).toEqual([
      ["Einleitung", "h-einleitung"],
      ["Methode", "h-methode"],
      ["Fazit", "h-fazit"],
      ["Ausblick", "_Toc0001"]
    ]);
    expect(xml).toMatch(
      /<w:pStyle w:val="Heading1"\/><\/w:pPr><w:bookmarkStart w:name="_Toc0001" w:id="(\d+)"\/><w:r><w:t xml:space="preserve">Ausblick<\/w:t><\/w:r><w:bookmarkEnd w:id="\1"\/><\/w:p>/
    );
    expect(instruction(xml)).toBe(code);
    expect(xml).not.toContain('w:dirty="true"');
    expect(pkg.text("word/settings.xml")).not.toContain("updateFields");
  });

  it("follows a renamed heading and drops a removed one", async () => {
    const pkg = await created();
    await editThenRefresh(pkg, (p) => replaceAll(p, "Methode", "Vorgehen"));
    expect(tocEntries(xmlOf(pkg)).map((entry) => [entry.title, entry.anchor])).toEqual([
      ["Einleitung", "h-einleitung"],
      ["Vorgehen", "h-methode"],
      ["Fazit", "h-fazit"]
    ]);
    const removed = await editThenRefresh(pkg, (p) => replaceAll(p, "Fazit", ""));
    expect(removed?.note).toContain("(2 entries;");
    expect(tocEntries(xmlOf(pkg)).map((entry) => entry.title)).toEqual(["Einleitung", "Vorgehen"]);
  });

  it("rebuilds a TOC an earlier edit marked dirty — byte-for-byte what create_document wrote", async () => {
    const pkg = await created();
    const original = xmlOf(pkg);
    pkg.setText(
      DOCUMENT,
      original.replace(
        'w:fldCharType="begin" w:dirty="false"',
        'w:fldCharType="begin" w:dirty="true"'
      )
    );
    const result = await refreshTocAfterHeadingEdit(pkg, docxHeadingTexts(pkg));
    expect(result?.note).toContain("Table of contents updated (3 entries;");
    expect(xmlOf(pkg)).toBe(original);
  });

  it("does nothing when the headings did not change and the field is clean", async () => {
    const pkg = await created();
    expect(await editThenRefresh(pkg, (p) => replaceAll(p, "Ende.", "Schluss."))).toBeNull();
  });

  it("moves an entry to the next page when a page break comes before its heading", async () => {
    const pkg = await created();
    const fazitPage = () => tocEntries(xmlOf(pkg)).find((entry) => entry.title === "Fazit")!.page;
    await refreshTocAfterHeadingEdit(pkg, []);
    const before = Number(fazitPage());
    const xml = xmlOf(pkg);
    const fazit = xml.lastIndexOf("<w:p>", xml.indexOf('w:name="h-fazit"'));
    pkg.setText(
      DOCUMENT,
      xml.slice(0, fazit) + '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' + xml.slice(fazit)
    );
    await refreshTocAfterHeadingEdit(pkg, []);
    expect(Number(fazitPage())).toBe(before + 1);
  });

  it("rebuilds a TOC Word wrote: keeps its field-code runs, links its _Toc bookmarks, numbers new ones after them", async () => {
    const pkg = await created({ blocks: [{ paragraph: "x" }] });
    pkg.setText(
      "word/styles.xml",
      pkg
        .text("word/styles.xml")!
        .replace(
          "</w:styles>",
          '<w:style w:type="paragraph" w:styleId="berschrift1"><w:name w:val="heading 1"/></w:style></w:styles>'
        )
    );
    const code =
      '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> TOC \\o "1-3" \\h \\z \\u </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>';
    const close = '<w:r><w:rPr><w:b/><w:noProof/></w:rPr><w:fldChar w:fldCharType="end"/></w:r>';
    const pageRef =
      '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGEREF _Toc152000001 \\h </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>7</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>';
    const body = [
      '<w:sdt><w:sdtPr><w:docPartObj><w:docPartGallery w:val="Table of Contents"/></w:docPartObj></w:sdtPr><w:sdtContent>',
      '<w:p><w:pPr><w:pStyle w:val="Inhaltsverzeichnisberschrift"/></w:pPr><w:r><w:t>Inhalt</w:t></w:r></w:p>',
      `<w:p><w:pPr><w:pStyle w:val="Verzeichnis1"/></w:pPr>${code}<w:hyperlink w:anchor="_Toc152000001" w:history="1"><w:r><w:t>Einleitung</w:t></w:r><w:r><w:tab/></w:r>${pageRef}</w:hyperlink></w:p>`,
      `<w:p>${close}</w:p>`,
      "</w:sdtContent></w:sdt>",
      '<w:p><w:pPr><w:pStyle w:val="berschrift1"/></w:pPr><w:bookmarkStart w:id="0" w:name="_Toc152000001"/><w:r><w:t>Einleitung</w:t></w:r><w:bookmarkEnd w:id="0"/></w:p>',
      "<w:p><w:r><w:t>Text.</w:t></w:r></w:p>"
    ].join("");
    pkg.setText(DOCUMENT, xmlOf(pkg).replace(/<w:body>[\s\S]*?(?=<w:sectPr>)/, `<w:body>${body}`));
    const result = await editThenRefresh(pkg, (p) => appendHeading(p, "Fazit"));
    const xml = xmlOf(pkg);
    expect(result?.note).toContain("(2 entries;");
    expect(xml).toContain(code);
    expect(xml).toContain(`${close}</w:p></w:sdtContent>`);
    expect(xml).toContain("<w:t>Inhalt</w:t>");
    expect(xml).not.toContain("PAGEREF");
    expect(tocEntries(xml).map((entry) => [entry.title, entry.anchor, entry.page])).toEqual([
      ["Einleitung", "_Toc152000001", "1"],
      ["Fazit", "_Toc152000002", "1"]
    ]);
    expect(xml).toContain(
      '<w:bookmarkStart w:name="_Toc152000002" w:id="1"/><w:r><w:t xml:space="preserve">Fazit</w:t></w:r><w:bookmarkEnd w:id="1"/>'
    );
  });

  it("leaves a TOC it cannot rewrite safely exactly as it is, and says so", async () => {
    const cases: Array<{ name: string; change: (xml: string) => string; reason: string }> = [
      {
        name: "switch it does not reproduce",
        change: (xml) =>
          xml.replace(/(<w:instrText[^>]*>)TOC [^<]*/, '$1TOC \\o "1-3" \\h \\t "Anhang;1"'),
        reason: 'it uses \\t "Anhang;1"'
      },
      {
        name: "a table inside the result",
        change: (xml) =>
          xml.replace(
            /<w:sdtContent><w:p>[\s\S]*?<\/w:p>/,
            (first) => `${first}<w:tbl><w:tr><w:tc><w:p/></w:tc></w:tr></w:tbl>`
          ),
        reason: "not a plain run of paragraphs"
      },
      {
        name: "numbered headings",
        change: (xml) =>
          xml.replace(
            '<w:pStyle w:val="Heading1"/>',
            '<w:pStyle w:val="Heading1"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="3"/></w:numPr>'
          ),
        reason: "numbered by Word"
      }
    ];
    for (const { name, change, reason } of cases) {
      const pkg = await created();
      pkg.setText(DOCUMENT, change(xmlOf(pkg)));
      appendHeading(pkg, "Ausblick");
      const edited = xmlOf(pkg);
      const result = await refreshTocAfterHeadingEdit(pkg, ["Einleitung", "Methode", "Fazit"]);
      expect(result?.note, name).toContain("The table of contents was not updated because");
      expect(result?.note, name).toContain(reason);
      expect(result?.note, name).toContain("Update Field (F9)");
      expect(xmlOf(pkg), name).toBe(edited);
    }
  });
});
