import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";

import { strFromU8, unzipSync } from "fflate";
import { afterAll, describe, expect, it } from "vitest";

import { buildEditableDeck, exportEditableDeck } from "./artifact-export-pptx-editable.js";
import type { SlideLayer } from "./artifact-export-pptx-layers.js";
import { keepableLink, keepSlideLinks, pptxHyperlink } from "./artifact-export-pptx-links.js";
import { planMasters } from "./artifact-export-pptx-masters.js";
import { disposeAllWarmBrowsers } from "../browser-verify/warm-session.js";
import type { DeckSlideText, DeckTextBox } from "../deck/deck-slide-text-script.js";

function chromiumAvailable(): boolean {
  try {
    const require = createRequire(import.meta.url);
    const { chromium } = require("playwright") as typeof import("playwright");
    return existsSync(chromium.executablePath());
  } catch {
    return false;
  }
}

afterAll(async () => {
  await disposeAllWarmBrowsers();
});

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
  "base64"
);

describe("keepableLink", () => {
  it("keeps web, mail and phone targets and normalizes them", () => {
    expect(keepableLink({ url: "https://example.test/a b?x=1" }, 3)).toEqual({
      url: "https://example.test/a%20b?x=1"
    });
    expect(keepableLink({ url: "mailto:crew@example.test", title: " " }, 3)).toEqual({
      url: "mailto:crew@example.test"
    });
    expect(keepableLink({ url: "tel:+15550100", title: "Call us" }, 3)).toEqual({
      url: "tel:+15550100",
      title: "Call us"
    });
  });

  it("drops every other scheme and anything that is not a URL", () => {
    for (const url of [
      "javascript:alert(1)",
      "JaVaScRiPt:alert(1)",
      "data:text/html,<p>x</p>",
      "file:///etc/hosts",
      "blob:https://example.test/1",
      "ftp://example.test/",
      "about:blank",
      "guide.html",
      ""
    ]) {
      expect(keepableLink({ url }, 3)).toBeUndefined();
    }
    expect(keepableLink(undefined, 3)).toBeUndefined();
    expect(keepableLink({}, 3)).toBeUndefined();
  });

  it("keeps a slide only inside the deck", () => {
    expect(keepableLink({ slide: 3, title: "Next" }, 3)).toEqual({ slide: 3, title: "Next" });
    expect(keepableLink({ slide: 4 }, 3)).toBeUndefined();
    expect(keepableLink({ slide: 0 }, 3)).toBeUndefined();
    expect(keepableLink({ slide: 1.5 }, 3)).toBeUndefined();
  });
});

describe("pptxHyperlink", () => {
  it("names the target the way pptxgenjs reads it", () => {
    expect(pptxHyperlink({ url: "https://example.test/", title: "Open" })).toEqual({
      url: "https://example.test/",
      tooltip: "Open"
    });
    expect(pptxHyperlink({ slide: 2 })).toEqual({ slide: 2 });
  });
});

const run = (text: string, extra: object = {}) => ({
  text,
  font: "Arial",
  sizePx: 40,
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  color: "112233",
  alpha: 1,
  spacingPx: 0,
  ...extra
});

const textBox = (runs: ReturnType<typeof run>[]): DeckTextBox => ({
  x: 192,
  y: 108,
  w: 960,
  h: 120,
  wrap: true,
  rtl: false,
  indentPx: 0,
  paragraphs: [{ runs, align: "left", lineHeightPx: 48, spaceBeforePx: 0, level: 0 }]
});

const slideText = (boxes: DeckTextBox[]): DeckSlideText => ({ width: 1920, height: 1080, boxes });

const layer = (id: number, extra: Partial<SlideLayer> = {}): SlideLayer => ({
  id,
  mode: "atomic",
  image: TINY_PNG,
  x: 100 * id,
  y: 600,
  w: 80,
  h: 40,
  key: id,
  ...extra
});

describe("keepSlideLinks", () => {
  it("filters the links of runs and layers in place", () => {
    const text = slideText([
      textBox([
        run("ok", { link: { url: "https://example.test/" } }),
        run("bad", { link: { url: "javascript:void(0)" } }),
        run("plain")
      ])
    ]);
    const layers = [layer(0, { link: { slide: 9 } }), layer(1, { link: { slide: 2 } })];
    keepSlideLinks(text, layers, 3);
    const runs = text.boxes[0]!.paragraphs[0]!.runs;
    expect(runs.map((r) => r.link)).toEqual([
      { url: "https://example.test/" },
      undefined,
      undefined
    ]);
    expect("link" in runs[1]!).toBe(false);
    expect(layers.map((l) => l.link)).toEqual([undefined, { slide: 2 }]);
  });
});

async function slidesOf(body: Buffer): Promise<Record<string, Uint8Array>> {
  return unzipSync(new Uint8Array(body));
}

const part = (files: Record<string, Uint8Array>, name: string): string => strFromU8(files[name]!);

describe("links and descriptions in the written deck", () => {
  it("writes run hyperlinks that keep the run's colour and underline, and picture links and descriptions", async () => {
    const body = await buildEditableDeck(
      [
        {
          image: TINY_PNG,
          text: slideText([
            textBox([
              run("Read the "),
              run("guide", {
                color: "1D6FB8",
                underline: true,
                link: { url: "https://example.test/guide?a=1&b=2", title: 'Say "hi" <now>' }
              }),
              run(" or "),
              run("mail us", { color: "AA3333", link: { url: "mailto:crew@example.test" } }),
              run(" or "),
              run("next", { link: { slide: 2 } })
            ])
          ]),
          layers: [
            layer(0, { alt: 'Orchard "logo" & <seal>', link: { url: "https://example.test/" } }),
            layer(1, { alt: "NEW" }),
            layer(2, { decorative: true }),
            layer(3, { link: { slide: 2 } }),
            layer(4)
          ],
          notes: ""
        },
        { image: TINY_PNG, text: slideText([textBox([run("Roadmap")])]), notes: "" }
      ],
      "fixture"
    );
    const files = await slidesOf(body);
    const xml = part(files, "ppt/slides/slide1.xml");
    const rels = part(files, "ppt/slides/_rels/slide1.xml.rels");

    // external runs: one relationship each, written External
    const runOf = (text: string) =>
      new RegExp(`<a:r><a:rPr[^>]*>(?:(?!</a:r>)[\\s\\S])*?<a:t>${text}</a:t>`).exec(xml)![0];
    const guide = runOf("guide");
    expect(guide).toContain('u="sng"');
    expect(guide).toContain('<a:srgbClr val="1D6FB8"/>');
    expect(guide).toContain('tooltip="Say &quot;hi&quot; &lt;now&gt;"');
    expect(guide).toContain('val="tx"');
    const linkRid = (text: string) => /hlinkClick r:id="(rId\d+)"/.exec(runOf(text))?.[1];
    const target = (rid: string) => new RegExp(`<Relationship Id="${rid}"[^>]*/>`).exec(rels)![0];
    expect(target(linkRid("guide")!)).toContain('Target="https://example.test/guide?a=1&amp;b=2"');
    expect(target(linkRid("guide")!)).toContain('TargetMode="External"');
    expect(target(linkRid("mail us")!)).toContain('Target="mailto:crew@example.test"');
    // a run without an underline on the page does not get PowerPoint's default one
    const mail = runOf("mail us");
    expect(mail).toContain('u="none"');
    expect(mail).toContain('<a:srgbClr val="AA3333"/>');
    // text without a link has none
    expect(runOf("Read the ")).not.toContain("hlinkClick");

    // slide link: a relationship to the slide part and the jump action
    expect(runOf("next")).toContain('action="ppaction://hlinksldjump"');
    expect(target(linkRid("next")!)).toMatch(/Target="slide2\.xml"/);
    expect(target(linkRid("next")!)).not.toContain("TargetMode");

    // pictures: link, description and decorative marking
    const pictures = [...xml.matchAll(/<p:pic>[\s\S]*?<\/p:pic>/g)].map((m) => m[0]);
    expect(pictures).toHaveLength(5);
    const props = pictures.map((pic) => /<p:cNvPr[\s\S]*?<\/p:cNvPr>/.exec(pic)![0]);
    expect(props[0]).toContain('name="Picture 1"');
    expect(props[0]).toContain('descr="Orchard &quot;logo&quot; &amp; &lt;seal&gt;"');
    expect(props[0]).toMatch(/<a:hlinkClick r:id="rId\d+"/);
    expect(props[0]).not.toContain("adec:decorative");
    expect(target(/hlinkClick r:id="(rId\d+)"/.exec(props[0]!)![1]!)).toContain(
      'Target="https://example.test/"'
    );
    expect(props[1]).toContain('descr="NEW"');
    expect(props[1]).not.toContain("adec:decorative");
    expect(props[2]).toContain('descr=""');
    expect(props[2]).toContain(
      '<adec:decorative xmlns:adec="http://schemas.microsoft.com/office/drawing/2017/decorative" val="1"/>'
    );
    expect(props[2]).toContain("{C183D7F6-B498-43B3-948B-1728B52AA6E4}");
    // an undescribed picture that opens something is not decorative
    expect(props[3]).toContain('descr=""');
    expect(props[3]).toContain('action="ppaction://hlinksldjump"');
    expect(props[3]).not.toContain("adec:decorative");
    // a graphic nothing vouches for is neither described nor marked, so the checker flags it
    expect(props[4]).toContain('descr=""');
    expect(props[4]).not.toContain("adec:decorative");
    // names stay the selection-pane names the grouping relies on
    expect(props.map((p) => /name="([^"]*)"/.exec(p)![1])).toEqual([
      "Picture 1",
      "Picture 2",
      "Picture 3",
      "Picture 4",
      "Picture 5"
    ]);
    expect(xml).not.toContain("preencoded");
  });

  it("keeps a linked part on its slide and gives layout pictures their description", async () => {
    const chrome = (extra: Partial<SlideLayer>) => layer(7, { x: 40, y: 20, ...extra });
    const slide = (n: number) => ({
      image: TINY_PNG,
      text: slideText([textBox([run(`Slide ${n}`)])]),
      layers: [
        chrome({ alt: "Orchard logo" }),
        chrome({ x: 900, link: { url: "https://example.test/" } })
      ],
      notes: ""
    });
    const body = await buildEditableDeck([slide(1), slide(2), slide(3)], "fixture");
    const files = await slidesOf(body);
    const layouts = Object.keys(files).filter((name) =>
      /^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(name)
    );
    const layoutXml = layouts.map((name) => part(files, name)).join("");
    expect(layoutXml).toContain('descr="Orchard logo"');
    expect(layoutXml).not.toContain("hlinkClick");
    for (const n of [1, 2, 3]) {
      const rels = part(files, `ppt/slides/_rels/slide${n}.xml.rels`);
      expect(rels).toContain('Target="https://example.test/"');
      expect(part(files, `ppt/slides/slide${n}.xml`)).toContain("<p:pic>");
    }
  });
});

describe("planMasters with descriptions and links", () => {
  const slideWith = (extra: Partial<SlideLayer>) => ({
    image: TINY_PNG,
    parts: [{ layer: layer(1, extra) }]
  });

  it("moves a repeated picture only when every slide describes it the same way", () => {
    const same = planMasters([slideWith({ alt: "Seal" }), slideWith({ alt: "Seal" })]);
    expect(same.slides.map((slide) => slide.moved)).toEqual([[true], [true]]);
    const differing = planMasters([slideWith({ alt: "Seal" }), slideWith({ alt: "Crest" })]);
    expect(differing.slides.map((slide) => slide.moved)).toEqual([[false], [false]]);
  });

  it("keeps a picture that opens something on its slide", () => {
    const linked = planMasters([
      slideWith({ link: { url: "https://example.test/" } }),
      slideWith({ link: { url: "https://example.test/" } })
    ]);
    expect(linked.slides.map((slide) => slide.moved)).toEqual([[false], [false]]);
  });
});

const IMG = (fill: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><rect width="160" height="90" fill="${fill}"/></svg>`
  )}`;

const STAGE = readFileSync(
  new URL("../../../design-pack/parts/deck-stage.html", import.meta.url),
  "utf8"
);
const STAGE_STYLE = /<style data-deck-stage>[\s\S]*?<\/style>/.exec(STAGE)![0];
const STAGE_SCRIPT = /<script data-deck-stage>[\s\S]*?<\/script>/.exec(STAGE)![0];

const DECK = `<!doctype html><html><head><title>Orchard day</title>${STAGE_STYLE}
<style>
  body { margin: 0; font-family: Arial, sans-serif; }
  [data-slide] { background: #f7f3ea; color: #1d2b24; }
  .abs { position: absolute; margin: 0; }
  .lead { left: 160px; top: 140px; width: 1300px; font: 400 40px/1.4 Arial, sans-serif; }
  .lead a.guide { color: #1d6fb8; text-decoration: underline; }
  .lead a.mail { color: #a33a3a; text-decoration: none; }
  .lead a.road { color: #2f5a50; text-decoration: none; }
  .lead a.bad { color: #555555; text-decoration: none; }
  .logo { left: 160px; top: 520px; }
  .logo img { display: block; width: 160px; height: 90px; }
  .photo { left: 400px; top: 520px; width: 160px; height: 90px; }
  .chart { left: 640px; top: 520px; }
  .bare { left: 1500px; top: 520px; width: 160px; height: 90px; }
  .plain { left: 1500px; top: 700px; }
  .blob { left: 160px; top: 800px; width: 160px; height: 90px; background: #e6c9b5; }
  .quiet { left: 880px; top: 520px; width: 160px; height: 90px; }
  .badge { left: 1200px; top: 540px; padding: 14px 28px; background: #c1512f; color: #ffffff;
    font: 700 30px/1 Arial, sans-serif; transform: rotate(-8deg); }
  h2 { left: 160px; top: 160px; font: 700 64px/1.1 Arial, sans-serif; }
</style></head><body>
<div data-deck>
  <section data-slide>
    <p class="abs lead">Read our <a class="guide" href="https://example.test/guide?a=1&amp;b=2" title="Open the guide">field guide</a> first, write to
      <a class="mail" href="mailto:crew@example.test">crew@example.test</a>, see <a class="road" href="#roadmap">the roadmap</a>
      or <a class="bad" href="javascript:alert(1)">this</a>.</p>
    <a class="abs logo" href="https://example.test/home" title="Home page"><img src="${IMG("#2f5a50")}" alt="Orchard logo"></a>
    <img class="abs photo" src="${IMG("#d9a441")}" alt="Sunrise over the orchard">
    <svg class="abs chart" width="160" height="90" viewBox="0 0 160 90"><title>Seedling growth</title><rect width="160" height="90" fill="#7aa874"/></svg>
    <img class="abs quiet" src="${IMG("#8a8a8a")}" alt="">
    <div class="abs badge">NEW</div>
    <img class="abs bare" src="${IMG("#4a6fa5")}">
    <svg class="abs plain" width="160" height="90" viewBox="0 0 160 90"><rect width="160" height="90" fill="#a54a6f"/></svg>
    <div class="abs blob"></div>
  </section>
  <section data-slide>
    <h2 id="roadmap">Roadmap</h2>
  </section>
</div>${STAGE_SCRIPT}</body></html>`;

describe.skipIf(!chromiumAvailable())("links and descriptions (Chromium)", () => {
  it("reads links and picture descriptions off the rendered page into the pptx", async () => {
    const deck = await exportEditableDeck(DECK, { title: "orchard" });
    expect(deck?.pictureSlides).toEqual([]);
    const files = await slidesOf(deck!.body);
    const xml = part(files, "ppt/slides/slide1.xml");
    const rels = part(files, "ppt/slides/_rels/slide1.xml.rels");
    const relationship = (rid: string) =>
      new RegExp(`<Relationship Id="${rid}"[^>]*/>`).exec(rels)![0];
    const run = (text: string) =>
      new RegExp(`<a:r><a:rPr[^>]*>(?:(?!</a:r>)[\\s\\S])*?<a:t>${text}</a:t>`).exec(xml)?.[0];

    // external link mid-sentence: kept as the page shows it
    const guide = run("field guide")!;
    expect(guide).toContain('u="sng"');
    expect(guide).toContain('<a:srgbClr val="1D6FB8"/>');
    expect(guide).toContain('tooltip="Open the guide"');
    const guideTarget = relationship(/hlinkClick r:id="(rId\d+)"/.exec(guide)![1]!);
    expect(guideTarget).toContain('Target="https://example.test/guide?a=1&amp;b=2"');
    expect(guideTarget).toContain('TargetMode="External"');
    // the text around it stays plain
    expect(xml).toMatch(/<a:t>Read our <\/a:t>/);
    expect(run("Read our ")).not.toContain("hlinkClick");

    // mailto, no underline on the page
    const mail = run("crew@example.test")!;
    expect(mail).toContain('u="none"');
    expect(mail).toContain('<a:srgbClr val="A33A3A"/>');
    expect(relationship(/hlinkClick r:id="(rId\d+)"/.exec(mail)![1]!)).toContain(
      'Target="mailto:crew@example.test"'
    );

    // #roadmap sits on slide 2
    const road = run("the roadmap")!;
    expect(road).toContain('action="ppaction://hlinksldjump"');
    expect(relationship(/hlinkClick r:id="(rId\d+)"/.exec(road)![1]!)).toContain(
      'Target="slide2.xml"'
    );

    // a javascript: link is not written, its text stays
    const bad = run("this")!;
    expect(bad).not.toContain("hlinkClick");
    expect(xml).not.toContain("javascript");
    expect(rels).not.toContain("javascript");

    // pictures
    const props = [...xml.matchAll(/<p:pic>[\s\S]*?<\/p:pic>/g)].map(
      (m) => /<p:cNvPr[\s\S]*?<\/p:cNvPr>/.exec(m[0])![0]
    );
    const byDescr = (descr: string) => props.find((p) => p.includes(`descr="${descr}"`));
    const logo = byDescr("Orchard logo")!;
    expect(logo).toContain('tooltip="Home page"');
    expect(relationship(/hlinkClick r:id="(rId\d+)"/.exec(logo)![1]!)).toContain(
      'Target="https://example.test/home"'
    );
    expect(byDescr("Sunrise over the orchard")).toBeDefined();
    expect(byDescr("Seedling growth")).toBeDefined();
    expect(byDescr("NEW")).toBeDefined();
    expect(byDescr("Sunrise over the orchard")).not.toContain("adec:decorative");
    // decorative on evidence only: the alt="" image and the CSS-only block (a native shape), nothing that has a description
    const decorative = props.filter((p) => p.includes("adec:decorative"));
    expect(decorative).toHaveLength(1);
    expect(decorative.every((p) => p.includes('descr=""'))).toBe(true);
    const blob = /<p:sp>(?:(?!<\/p:sp>)[\s\S])*name="Shape 1"[\s\S]*?<\/p:sp>/.exec(xml)![0];
    expect(blob).toContain("adec:decorative");
    expect(blob).toContain('descr=""');
    // an <img> without alt and an inline svg without title are left for PowerPoint's checker
    const unvouched = props.filter((p) => p.includes('descr=""') && !p.includes("adec:decorative"));
    expect(unvouched).toHaveLength(2);
    expect(props).toHaveLength(7);
    expect(xml).not.toContain("preencoded");
  }, 120_000);
});
