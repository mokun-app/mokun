import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { OoxmlPackage } from "./ooxml-package.js";
import { applyPptxTemplateMaster } from "./pptx-template-master.js";

type Deck = InstanceType<typeof import("pptxgenjs").default>;

async function newDeck(): Promise<Deck> {
  const mod = (await import("pptxgenjs")) as unknown as { default?: new () => Deck };
  const Ctor = (mod.default ?? mod) as new () => Deck;
  return new Ctor();
}

/** A corporate-style template: 4:3, a master with a logo text and a blank layout, two sample slides with notes. */
async function corporateTemplate(): Promise<Buffer> {
  const pptx = await newDeck();
  pptx.layout = "LAYOUT_4x3";
  pptx.defineSlideMaster({
    title: "Firmen-Master",
    background: { color: "0B2545" },
    objects: [
      { text: { text: "ACME LOGO", options: { x: 0.3, y: 0.2, w: 3, h: 0.5, color: "FFFFFF" } } }
    ]
  });
  for (const label of ["Vorlage eins", "Vorlage zwei"]) {
    const slide = pptx.addSlide({ masterName: "Firmen-Master" });
    slide.addText(label, { x: 1, y: 2, w: 6, h: 1 });
    slide.addNotes(`Notiz ${label}`);
  }
  return (await pptx.write({ outputType: "nodebuffer" })) as Buffer;
}

const PNG_1PX =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function unzipText(file: string, part: string): string {
  return execFileSync("unzip", ["-p", file, part], {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024
  });
}

describe("full PowerPoint templates (Phase 8)", () => {
  it("rebuilds the deck on the template's masters, drops its sample slides and keeps notes and pictures", async () => {
    const deck = await newDeck();
    deck.layout = "LAYOUT_WIDE";
    const title = deck.addSlide();
    title.background = { color: "FFFFFF" };
    title.addText("Quartalsbericht", { x: 0.5, y: 0.5, w: 12.33, h: 1.2 });
    title.addNotes("Begrüßung");
    const numbers = deck.addSlide();
    numbers.addText("Umsatz +12 %", { x: 0.5, y: 2, w: 12.33, h: 1 });
    numbers.addImage({ data: `image/png;base64,${PNG_1PX}`, x: 9, y: 4, w: 3, h: 2 });
    const generated = (await deck.write({ outputType: "nodebuffer" })) as Buffer;

    const { bytes, outcome } = await applyPptxTemplateMaster(generated, await corporateTemplate());
    expect(outcome).toMatchObject({ slides: 2, scaled: true });
    const root = await makeTempDir("mokun-pptx-template-");
    const file = path.join(root, "quartal.pptx");
    await writeFile(file, bytes);
    const pkg = await OoxmlPackage.open(bytes);

    const presentation = pkg.text("ppt/presentation.xml")!;
    expect([...presentation.matchAll(/<p:sldId /g)]).toHaveLength(2);
    expect(presentation).toMatch(/<p:sldSz cx="9144000" cy="6858000"/); // the template's 4:3 size
    const slides = pkg.names().filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
    expect(slides).toHaveLength(2);
    const text = slides.map((n) => pkg.text(n)).join("\n");
    expect(text).toContain("Quartalsbericht");
    expect(text).not.toContain("Vorlage eins");
    expect(text).not.toContain("<p:bg>");
    // Every slide sits on a layout of the template's master, whose logo survives.
    const masters = pkg
      .names()
      .filter((n) => /^ppt\/slideMasters\/slideMaster\d+\.xml$/.test(n))
      .map((n) => pkg.text(n))
      .join("\n");
    const layouts = pkg
      .names()
      .filter((n) => /^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(n))
      .map((n) => pkg.text(n))
      .join("\n");
    expect(masters + layouts).toContain("ACME LOGO");
    expect(
      pkg.names().some((n) => /^ppt\/media\/.+\.png$/.test(n) && n !== "ppt/media/image1.png") ||
        pkg.has("ppt/media/image1.png")
    ).toBe(true);
    // …and each slide sits on the layout the template's own slides used, which carries the branding.
    for (const slide of slides) {
      const layout = /Target="\.\.\/slideLayouts\/(slideLayout\d+\.xml)"/.exec(
        pkg.text(pkg.relsPath(slide))!
      )?.[1];
      expect(pkg.text(`ppt/slideLayouts/${layout}`)).toContain("ACME LOGO");
    }
    const notes = pkg
      .names()
      .filter((n) => /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(n))
      .map((n) => pkg.text(n))
      .join("\n");
    expect(notes).toContain("Begrüßung");
    expect(notes).not.toContain("Notiz Vorlage");
    // Shapes were scaled from 16:9 to 4:3: nothing sticks out of the slide.
    for (const m of text.matchAll(/<a:off x="(-?\d+)" y="-?\d+"\/><a:ext cx="(\d+)"/g))
      expect(Number(m[1]) + Number(m[2])).toBeLessThanOrEqual(9144000 + 1);
    // The package stays consistent: every part a relationship names exists.
    for (const name of pkg.names().filter((n) => n.endsWith(".rels"))) {
      const owner = name === "_rels/.rels" ? "" : name.replace(/_rels\/([^/]+)\.rels$/, "$1");
      for (const m of pkg.text(name)!.matchAll(/Target="([^"]+)"(?![^>]*TargetMode="External")/g)) {
        const target = m[1]!.startsWith("/")
          ? m[1]!.slice(1)
          : path.posix.normalize(path.posix.join(owner ? path.posix.dirname(owner) : "", m[1]!));
        expect(pkg.has(target), `${name} → ${target}`).toBe(true);
      }
    }
    expect(pkg.text("[Content_Types].xml")).toContain("presentationml.presentation.main+xml");
    // A real zip reader accepts the file.
    expect(unzipText(file, "ppt/presentation.xml")).toContain("<p:sldIdLst>");
  });

  it("accepts a .potx without a slide list", async () => {
    const template = await OoxmlPackage.open(await corporateTemplate());
    template.setText(
      "ppt/presentation.xml",
      template.text("ppt/presentation.xml")!.replace(/<p:sldIdLst>[\s\S]*?<\/p:sldIdLst>/, "")
    );
    const ct = template.text("[Content_Types].xml")!;
    template.setText(
      "[Content_Types].xml",
      ct.replace("presentationml.presentation.main+xml", "presentationml.template.main+xml")
    );
    const deck = await newDeck();
    deck.addSlide().addText("Hallo", { x: 1, y: 1, w: 4, h: 1 });
    const generated = (await deck.write({ outputType: "nodebuffer" })) as Buffer;
    const { bytes, outcome } = await applyPptxTemplateMaster(generated, template.toBuffer());
    expect(outcome).toMatchObject({ slides: 1, scaled: true });
    const out = await OoxmlPackage.open(bytes);
    expect(out.text("ppt/presentation.xml")).toMatch(
      /<\/p:sldMasterIdLst>(<p:notesMasterIdLst>[\s\S]*?<\/p:notesMasterIdLst>)?<p:sldIdLst><p:sldId /
    );
    expect(out.text("[Content_Types].xml")).not.toContain("template.main+xml");
  });
});
