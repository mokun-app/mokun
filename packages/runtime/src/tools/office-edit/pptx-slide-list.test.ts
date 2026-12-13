import { describe, expect, it } from "vitest";

import { buildSampleTemplate } from "../../design/fixtures/office/build-template.js";
import { resolvePartPath } from "../document/zip-read.js";
import { OoxmlPackage } from "./ooxml-package.js";
import { rels } from "./pptx-package-graph.js";
import {
  applyPptxTemplateMaster,
  emptyDeckFromTemplate,
  withoutSlides
} from "./pptx-template-master.js";
import {
  carryDocumentProperties,
  carrySections,
  findSlideIdTag,
  keepSlides,
  stripSlideNaming
} from "./pptx-slide-list.js";

const MS = "http://schemas.microsoft.com/office/";
const OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PKG = "http://schemas.openxmlformats.org/package/2006/relationships";
const SECTIONS =
  '<p:ext uri="{521415D9-36F7-43E2-AB2F-B90AF26B5E84}"><p14:sectionLst xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main">' +
  '<p14:section name="Alpha Chapter" id="{00000001-0000-4000-8000-000000000000}"><p14:sldIdLst><p14:sldId id="256"/></p14:sldIdLst></p14:section>' +
  '<p14:section name="Beta Chapter" id="{00000002-0000-4000-8000-000000000000}"><p14:sldIdLst><p14:sldId id="257"/><p14:sldId id="258"/></p14:sldIdLst></p14:section>' +
  "</p14:sectionLst></p:ext>";
const CORE =
  '<?xml version="1.0" encoding="UTF-8"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Old Roadshow</dc:title><dc:creator>Alex Example</dc:creator><cp:lastModifiedBy>Sam Sample</cp:lastModifiedBy></cp:coreProperties>';
const APP =
  '<?xml version="1.0" encoding="UTF-8"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Slides>3</Slides><TitlesOfParts>Old Roadshow Opening</TitlesOfParts></Properties>';

/** A template of three slides in two sections, with the history and authorship PowerPoint keeps. */
async function staleTemplate(): Promise<OoxmlPackage> {
  const pkg = await OoxmlPackage.open(
    buildSampleTemplate({
      masters: [
        {
          placeholders: [],
          layouts: [
            { name: "Content", placeholders: [{ type: "sldNum", idx: 12, name: "Slide Number 3" }] }
          ]
        }
      ],
      slides: [{ layout: 1 }, { layout: 1 }, { layout: 1 }]
    })
  );
  const addToPresentation = (part: string, type: string, text: string, contentType: string) => {
    pkg.setText(part, text);
    pkg.addRelationship("ppt/presentation.xml", type, part.replace(/^ppt\//, ""));
    pkg.ensureOverride(part, contentType);
  };
  const addToRoot = (
    part: string,
    type: string,
    content: string | Uint8Array,
    contentType?: string
  ) => {
    if (typeof content === "string") pkg.setText(part, content);
    else pkg.setBytes(part, content);
    pkg.addRelationship("", type, part);
    if (contentType) pkg.ensureOverride(part, contentType);
  };
  addToPresentation(
    "ppt/changesInfos/changesInfo1.xml",
    `${MS}2016/11/relationships/changesInfo`,
    "<pc:chgInfo>Alex Example edited slide 2</pc:chgInfo>",
    "application/vnd.ms-powerpoint.changesinfo+xml"
  );
  addToPresentation(
    "ppt/revisionInfo.xml",
    `${MS}2015/10/relationships/revisionInfo`,
    "<p1510:revInfo>Sam Sample</p1510:revInfo>",
    "application/vnd.ms-powerpoint.revisioninfo+xml"
  );
  addToPresentation(
    "ppt/commentAuthors.xml",
    `${OFFICE}/commentAuthors`,
    '<p:cmAuthorLst><p:cmAuthor id="0" name="Alex Example"/></p:cmAuthorLst>',
    "application/vnd.openxmlformats-officedocument.presentationml.commentAuthors+xml"
  );
  addToPresentation(
    "ppt/presProps.xml",
    `${OFFICE}/presProps`,
    '<p:presentationPr><p:showPr><p:custShow id="0"/></p:showPr></p:presentationPr>',
    "application/vnd.openxmlformats-officedocument.presentationml.presProps+xml"
  );
  addToPresentation(
    "ppt/viewProps.xml",
    `${OFFICE}/viewProps`,
    "<p:viewPr><p:normalViewPr/></p:viewPr>",
    "application/vnd.openxmlformats-officedocument.presentationml.viewProps+xml"
  );
  addToRoot(
    "docProps/core.xml",
    `${PKG}/metadata/core-properties`,
    CORE,
    "application/vnd.openxmlformats-package.core-properties+xml"
  );
  addToRoot(
    "docProps/app.xml",
    `${OFFICE}/extended-properties`,
    APP,
    "application/vnd.openxmlformats-officedocument.extended-properties+xml"
  );
  addToRoot(
    "docProps/thumbnail.jpeg",
    `${PKG}/metadata/thumbnail`,
    Uint8Array.of(0xff, 0xd8, 0xff)
  );
  pkg.setText(
    "ppt/presentation.xml",
    (pkg.text("ppt/presentation.xml") ?? "").replace(
      "</p:presentation>",
      `<p:custShowLst><p:custShow name="Short Cut" id="0"><p:sldLst><p:sld r:id="rId101"/></p:sldLst></p:custShow></p:custShowLst><p:extLst>${SECTIONS}</p:extLst></p:presentation>`
    )
  );
  return pkg;
}

/** No override names a missing part, and no relationship points at one. */
function expectConsistent(pkg: OoxmlPackage): void {
  for (const [, part] of (pkg.text("[Content_Types].xml") ?? "").matchAll(
    /<Override PartName="\/([^"]+)"/g
  )) {
    expect(pkg.has(part!), `override of ${part} dangles`).toBe(true);
  }
  for (const relsPart of pkg.names().filter((n) => n.endsWith(".rels"))) {
    const owner = relsPart.replace(/(^|\/)_rels\//, "$1").replace(/\.rels$/, "");
    for (const rel of rels(pkg, owner)) {
      if (rel.external) continue;
      const target = resolvePartPath(owner, rel.target);
      expect(pkg.has(target), `${relsPart} points at missing ${target}`).toBe(true);
    }
  }
}

const STALE = [
  "Alpha Chapter",
  "Beta Chapter",
  "Alex Example",
  "Sam Sample",
  "Old Roadshow",
  "sectionLst",
  "custShow"
];

/** Nothing of the template's slide naming, history, authors or descriptions remains. */
function expectNoTraces(pkg: OoxmlPackage): void {
  const text = pkg
    .names()
    .map((n) => (/\.(xml|rels)$/.test(n) ? pkg.text(n) : ""))
    .join("\n");
  for (const stale of STALE) expect(text, stale).not.toContain(stale);
  expect(
    pkg.names().filter((n) => /changesInfo|revisionInfo|commentAuthors|thumbnail/.test(n))
  ).toEqual([]);
}

describe("slides leaving a presentation", () => {
  it("takes the section list, custom shows, history, authorship and descriptions with them", async () => {
    for (const clear of [withoutSlides, emptyDeckFromTemplate]) {
      const pkg = await staleTemplate();
      clear(pkg);
      expectNoTraces(pkg);
      expect(pkg.names().filter((n) => n.startsWith("ppt/slides/"))).toEqual([]);
      expectConsistent(pkg);
      const presentation = pkg.text("ppt/presentation.xml")!;
      expect(presentation).toContain("<p:sldIdLst></p:sldIdLst>");
      expect(presentation).not.toContain("extLst");
      expect(pkg.has("ppt/viewProps.xml")).toBe(true);
      expect(pkg.has("ppt/presProps.xml")).toBe(false); // it selected a custom show
    }
  });

  it("keeps the slides it is told to, and drops the rest with what names them", async () => {
    const pkg = await staleTemplate();
    keepSlides(pkg, (slide) => slide === "ppt/slides/slide2.xml");
    expect(pkg.names().filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))).toEqual([
      "ppt/slides/slide2.xml"
    ]);
    expect([...pkg.text("ppt/presentation.xml")!.matchAll(/<p:sldId /g)]).toHaveLength(1);
    expectNoTraces(pkg);
    expectConsistent(pkg);
  });

  it("strips the lists that name slide ids from a presentation's XML", () => {
    const xml = `<p:presentation><p:custShowLst><p:custShow/></p:custShowLst><p:extLst>${SECTIONS}<p:ext uri="{x}"><p15:keep/></p:ext></p:extLst></p:presentation>`;
    expect(stripSlideNaming(xml)).toBe(
      '<p:presentation><p:extLst><p:ext uri="{x}"><p15:keep/></p:ext></p:extLst></p:presentation>'
    );
  });

  it("describes the new deck by the generated deck's properties and sections", async () => {
    const template = await staleTemplate();
    emptyDeckFromTemplate(template);
    const generated = await staleTemplate();
    generated.setText(
      "docProps/core.xml",
      CORE.replace("Old Roadshow", "New Plan")
        .replaceAll("Alex Example", "Mokun")
        .replaceAll("Sam Sample", "Mokun")
    );
    carryDocumentProperties(generated, template);
    carrySections(generated, template);
    expect(template.text("docProps/core.xml")).toContain("New Plan");
    expect(template.text("docProps/core.xml")).not.toContain("Alex Example");
    expect(template.text("_rels/.rels")!.match(/core-properties/g)).toHaveLength(1);
    expect(template.text("[Content_Types].xml")).toContain('PartName="/docProps/core.xml"');
    expect(template.text("ppt/presentation.xml")).toContain("Alpha Chapter");
  });
});

describe("applyPptxTemplateMaster on a template with history", () => {
  it("leaves the template's sections, authorship and slide descriptions out of the deck", async () => {
    const generated = await OoxmlPackage.open(
      buildSampleTemplate({
        title: "Quarter Plan",
        masters: [{ placeholders: [], layouts: [{ name: "Blank", placeholders: [] }] }],
        slides: [{ layout: 1 }, { layout: 1 }]
      })
    );
    generated.setText(
      "docProps/core.xml",
      CORE.replace("Old Roadshow", "Quarter Plan")
        .replaceAll("Alex Example", "Mokun")
        .replaceAll("Sam Sample", "Mokun")
    );
    generated.addRelationship("", `${PKG}/metadata/core-properties`, "docProps/core.xml");
    generated.ensureOverride(
      "docProps/core.xml",
      "application/vnd.openxmlformats-package.core-properties+xml"
    );
    const { bytes } = await applyPptxTemplateMaster(
      generated.toBuffer(),
      (await staleTemplate()).toBuffer()
    );
    const deck = await OoxmlPackage.open(bytes);
    const text = deck
      .names()
      .map((n) => deck.text(n) ?? "")
      .join("\n");
    for (const stale of [
      "Alpha Chapter",
      "Alex Example",
      "Sam Sample",
      "Old Roadshow",
      "custShow"
    ]) {
      expect(text, stale).not.toContain(stale);
    }
    expect(deck.text("docProps/core.xml")).toContain("Quarter Plan");
    expect(
      deck.names().filter((n) => /changesInfo|revisionInfo|commentAuthors|thumbnail/.test(n))
    ).toEqual([]);
    expectConsistent(deck);
  });

  it("carries the generated deck's sections onto the new slide ids", async () => {
    const generated = await OoxmlPackage.open(
      buildSampleTemplate({
        masters: [{ placeholders: [], layouts: [{ name: "Blank", placeholders: [] }] }],
        slides: [{ layout: 1 }, { layout: 1 }]
      })
    );
    const sections = SECTIONS.replace('id="256"', 'id="300"')
      .replace('id="257"', 'id="301"')
      .replace('<p14:sldId id="258"/>', "");
    generated.setText(
      "ppt/presentation.xml",
      (generated.text("ppt/presentation.xml") ?? "")
        .replace('id="256" r:id="rId101"', 'id="300" r:id="rId101"')
        .replace('id="257" r:id="rId102"', 'id="301" r:id="rId102"')
        .replace("</p:presentation>", `<p:extLst>${sections}</p:extLst></p:presentation>`)
    );
    const { bytes } = await applyPptxTemplateMaster(
      generated.toBuffer(),
      (await staleTemplate()).toBuffer()
    );
    const presentation = (await OoxmlPackage.open(bytes)).text("ppt/presentation.xml")!;
    expect(presentation).toContain('<p14:section name="Alpha Chapter"');
    expect([...presentation.matchAll(/<p14:sldId id="(\d+)"/g)].map((m) => m[1])).toEqual([
      "256",
      "257"
    ]);
    expect(presentation).not.toContain('id="300"');
  });
});

describe("findSlideIdTag", () => {
  it("finds the slide-list tag by relationship id in both element forms and ignores section references", () => {
    const xml =
      '<p:sldIdLst><p:sldId id="256" r:id="rId2"/><p:sldId id="257" r:id="rId3"></p:sldId></p:sldIdLst><p14:sldId id="256"/>';
    expect(findSlideIdTag(xml, "rId2")).toBe('<p:sldId id="256" r:id="rId2"/>');
    expect(findSlideIdTag(xml, "rId3")).toBe('<p:sldId id="257" r:id="rId3"></p:sldId>');
    expect(findSlideIdTag(xml, "rId9")).toBeUndefined();
  });
});
