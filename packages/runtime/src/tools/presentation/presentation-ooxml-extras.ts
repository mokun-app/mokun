/**
 * OOXML extras pptxgenjs does not expose: slide transitions, appear animation,
 * section list, and theme latin typefaces (custom font names).
 */

import { readFile, writeFile } from "node:fs/promises";

import { stripSlideNaming } from "../office-edit/pptx-slide-list.js";
import type { PresentationSpec, SlideSpec } from "./presentation-generator-types.js";

const TRANSITIONS = new Set(["fade", "push", "wipe", "split", "reveal", "cover", "none"]);

function transitionXml(type: string | undefined): string {
  if (!type || type === "none" || !TRANSITIONS.has(type)) return "";
  return `<p:transition spd="med"><p:${type}/></p:transition>`;
}

function appearTimingXml(): string {
  return (
    `<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot">` +
    `<p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq">` +
    `<p:childTnLst><p:par><p:cTn id="3" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst>` +
    `<p:childTnLst><p:par><p:cTn id="4" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst>` +
    `<p:childTnLst><p:animEffect transition="in" filter="fade">` +
    `<p:cBhvr><p:cTn id="5" dur="500"/><p:tgtEl><p:spTgt spid="2"/></p:tgtEl></p:cBhvr>` +
    `</p:animEffect></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par>` +
    `</p:childTnLst></p:cTn></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>`
  );
}

/** pptxgenjs cannot color bullet glyphs; the theme wants them in the slide accent. */
function colorBullets(xml: string, color: string | undefined): string {
  if (!color || !/^[0-9A-F]{6}$/i.test(color)) return xml;
  return xml
    .split('<a:buSzPct val="100000"/><a:buChar ')
    .join(`<a:buClr><a:srgbClr val="${color}"/></a:buClr><a:buSzPct val="100000"/><a:buChar `);
}

/**
 * pptxgenjs restarts shape names per slide ("Shape 0", "Text 1", …). macOS
 * Quick Look caches drawn shapes by name across the deck and paints slide 1's
 * "Shape 0" onto every later slide's "Shape 0" — so names get a slide prefix.
 */
function uniqueShapeNames(xml: string, slideNumber: number): string {
  return xml.replace(
    /(<p:cNvPr id="\d+" name=")(Shape|Text|Image|Table|Chart|Picture|Object) (\d+)"/g,
    `$1$2 ${slideNumber}.$3"`
  );
}

function patchSlideXml(
  xml: string,
  slide: SlideSpec | undefined,
  slideNumber: number,
  bulletColor?: string
): string {
  if (!slide) return xml;
  let next = colorBullets(uniqueShapeNames(xml, slideNumber), bulletColor);
  const transition = transitionXml(slide.transition);
  if (transition && !next.includes("<p:transition")) {
    next = next.replace("</p:sld>", `${transition}</p:sld>`);
  }
  if (slide.animation && slide.animation !== "none" && !next.includes("<p:timing")) {
    next = next.replace("</p:sld>", `${appearTimingXml()}</p:sld>`);
  }
  return next;
}

function patchThemeFonts(xml: string, headingFont?: string, bodyFont?: string): string {
  let next = xml;
  if (headingFont) {
    next = next.replace(
      /(<a:majorFont>\s*<a:latin typeface=")[^"]+(")/,
      `$1${headingFont.replace(/"/g, "")}$2`
    );
  }
  if (bodyFont) {
    next = next.replace(
      /(<a:minorFont>\s*<a:latin typeface=")[^"]+(")/,
      `$1${bodyFont.replace(/"/g, "")}$2`
    );
  }
  return next;
}

function guid(index: number): string {
  const hex = index.toString(16).padStart(8, "0");
  return `{${hex}-0000-4000-8000-000000000000}`;
}

function sectionLstXml(spec: PresentationSpec): string {
  const sections = spec.sections ?? [];
  if (sections.length === 0) return "";
  const slides = spec.slides;
  const parts = sections.map((section, index) => {
    const start = Math.max(0, Math.floor(section.startSlide ?? 0));
    const end =
      index + 1 < sections.length
        ? Math.max(start, Math.floor(sections[index + 1]!.startSlide ?? slides.length))
        : slides.length;
    const ids = [];
    for (let i = start; i < end; i++) ids.push(`<p14:sldId id="${256 + i}"/>`);
    const name = (section.title || `Section ${index + 1}`).replace(/[<>&"]/g, "");
    return `<p14:section name="${name}" id="${guid(index + 1)}"><p14:sldIdLst>${ids.join("")}</p14:sldIdLst></p14:section>`;
  });
  return (
    `<p:extLst><p:ext uri="{521415D9-36F7-43E2-AB2F-B90AF26B5E84}">` +
    `<p14:sectionLst xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main">` +
    `${parts.join("")}</p14:sectionLst></p:ext></p:extLst>`
  );
}

function patchPresentationXml(xml: string, spec: PresentationSpec): string {
  const extra = sectionLstXml(spec);
  if (!extra) return xml;
  // The spec's sections replace any list the file has: an old one names other slides.
  const clean = stripSlideNaming(xml);
  if (clean.includes("</p:sldIdLst>")) {
    // Replacer functions: section names are model text, never `$&` patterns.
    return clean.replace("</p:sldIdLst>", () => `</p:sldIdLst>${extra}`);
  }
  return clean.replace("</p:presentation>", () => `${extra}</p:presentation>`);
}

export async function applyPresentationOoxmlExtras(
  absPath: string,
  spec: PresentationSpec,
  options: { bulletColors?: readonly string[] } = {}
): Promise<void> {
  const JSZipMod = await import("jszip");
  const JSZip = JSZipMod.default ?? JSZipMod;
  const zip = await JSZip.loadAsync(await readFile(absPath));
  const headingFont =
    typeof spec.theme === "object" && spec.theme && "headingFont" in spec.theme
      ? spec.theme.headingFont
      : undefined;
  const bodyFont =
    typeof spec.theme === "object" && spec.theme && "bodyFont" in spec.theme
      ? spec.theme.bodyFont
      : undefined;

  const slideFiles = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  for (const [index, name] of slideFiles.entries()) {
    const file = zip.file(name);
    if (!file) continue;
    const patched = patchSlideXml(
      await file.async("string"),
      spec.slides[index],
      index + 1,
      options.bulletColors?.[index]
    );
    zip.file(name, patched);
  }

  const theme = zip.file("ppt/theme/theme1.xml");
  if (theme && (headingFont || bodyFont)) {
    zip.file(
      "ppt/theme/theme1.xml",
      patchThemeFonts(await theme.async("string"), headingFont, bodyFont)
    );
  }

  const presentation = zip.file("ppt/presentation.xml");
  if (presentation) {
    zip.file(
      "ppt/presentation.xml",
      patchPresentationXml(await presentation.async("string"), spec)
    );
  }

  const out = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  await writeFile(absPath, out);
}
