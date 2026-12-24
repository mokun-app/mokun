/**
 * Full PowerPoint templates: the generated
 * deck's slides are transplanted into a copy of the template, so the result
 * carries the template's slide masters, layouts, theme, backgrounds and logos —
 * not only its colors and fonts. Template slides are dropped; each slide points
 * at the template's blank layout, or at the layout of that name when the caller
 * names one per slide; a slide's own background is removed so the master shows
 * (unless the caller keeps it); shapes are scaled when the template has another
 * slide size, stretched by default or fitted without distortion. Charts,
 * pictures, hyperlinks and speaker notes travel with their relationships.
 */

import path from "node:path";

import { resolvePartPath as resolve } from "../document/zip-read.js";
import { parseXml, slideListEntries } from "../../utils/xml-lite.js";
import { OoxmlPackage, unescapeXml } from "./ooxml-package.js";
import { contentTypeOf, removeOverride, rels, type Rel } from "./pptx-package-graph.js";
import { withLayoutPlaceholders } from "./pptx-slide-placeholders.js";
import {
  carryDocumentProperties,
  carrySections,
  keepSlides,
  REL_SLIDE
} from "./pptx-slide-list.js";
import { fitSlide, stretchSlide } from "./pptx-template-scale.js";
import { trimTrailing } from "../../utils/char-trim.js";

export { rels, type Rel };

const REL_NOTES_MASTER =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesMaster";
const PRESENTATION = "ppt/presentation.xml";
const DEFAULT_TYPES: Record<string, string> = {
  png: "image/png",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  gif: "image/gif",
  svg: "image/svg+xml",
  emf: "image/x-emf",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
};

function relative(fromPart: string, toPart: string): string {
  return path.posix.relative(path.posix.dirname(fromPart), toPart);
}

function ensureType(pkg: OoxmlPackage, part: string, type: string | null): void {
  if (type) {
    pkg.ensureOverride(part, type);
    return;
  }
  const ext = path.posix.extname(part).slice(1).toLowerCase();
  const xml = pkg.text("[Content_Types].xml") ?? "";
  if (DEFAULT_TYPES[ext] && !new RegExp(`Extension="${ext}"`, "i").test(xml)) {
    pkg.setText(
      "[Content_Types].xml",
      xml.replace(
        /(<Types[^>]*>)/,
        `$1<Default Extension="${ext}" ContentType="${DEFAULT_TYPES[ext]}"/>`
      )
    );
  }
}

function freeName(pkg: OoxmlPackage, wanted: string): string {
  if (!pkg.has(wanted)) return wanted;
  const ext = path.posix.extname(wanted);
  const stem = trimTrailing(wanted.slice(0, wanted.length - ext.length), "0123456789");
  for (let n = 1; ; n++) if (!pkg.has(`${stem}${n}${ext}`)) return `${stem}${n}${ext}`;
}

export function slideSize(pkg: OoxmlPackage): { cx: number; cy: number } {
  const m = /<p:sldSz\b[^>]*\bcx="(\d+)"[^>]*\bcy="(\d+)"/.exec(pkg.text(PRESENTATION) ?? "");
  return { cx: Number(m?.[1] ?? 12192000), cy: Number(m?.[2] ?? 6858000) };
}

/** Layouts the template's own sample slides sit on, most used first — where its author put the branding. */
function layoutsInUse(template: OoxmlPackage): string[] {
  const counts = new Map<string, number>();
  for (const rel of rels(template, PRESENTATION).filter((r) => r.type === REL_SLIDE)) {
    const slide = resolve(PRESENTATION, rel.target);
    const layout = rels(template, slide).find((r) => r.type.endsWith("/slideLayout"));
    if (layout) {
      const part = resolve(slide, layout.target);
      counts.set(part, (counts.get(part) ?? 0) + 1);
    }
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([part]) => part);
}

/**
 * Placeholders a slide's content would fill — date, footer and slide number
 * do not count. A layout without any is blank, whatever its (localized) name.
 */
function contentPlaceholderCount(xml: string): number {
  return [...xml.matchAll(/<p:ph\b([^>]*)\/?>/g)].filter(
    (match) => !/\btype="(?:dt|ftr|sldNum)"/.test(match[1] ?? "")
  ).length;
}

function layoutParts(pkg: OoxmlPackage): string[] {
  return pkg
    .names()
    .filter((n) => /^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(n))
    .sort((a, b) => a.length - b.length || a.localeCompare(b));
}

/** The layouts of a template by the name their `cSld` carries (a repeated name: the first), as a catalog lists them. */
export function templateLayoutParts(pkg: OoxmlPackage): Map<string, string> {
  const byName = new Map<string, string>();
  for (const part of layoutParts(pkg)) {
    const raw = /<p:cSld\b[^>]*\bname="([^"]*)"/.exec(pkg.text(part) ?? "")?.[1];
    const name = raw ? unescapeXml(raw) : (part.split("/").pop() ?? part).replace(/\.[^.]+$/, "");
    if (!byName.has(name)) byName.set(name, part);
  }
  return byName;
}

/**
 * The template layout our free-positioned slides sit on. Among the layouts the
 * template's sample slides use (else all of them): blank, else title-only, else
 * a content layout, a title layout last — then the most used / first.
 */
function chooseLayout(template: OoxmlPackage, used: readonly string[]): string {
  const all = layoutParts(template);
  const pool = used.filter((n) => template.has(n));
  const candidates = pool.length ? pool : all;
  const score = (name: string) => {
    const xml = template.text(name) ?? "";
    if (/\btype="blank"/.test(xml) || contentPlaceholderCount(xml) === 0) return 0;
    if (/\btype="titleOnly"/.test(xml)) return 1;
    if (/\btype="(title|ctrTitle|secHead)"/.test(xml)) return 3;
    return 2;
  };
  const best = [...candidates].sort((a, b) => score(a) - score(b))[0];
  if (!best) throw new Error("the template has no slide layouts");
  return best;
}

/** The package's masters, layouts and theme only: its slides and every part only they used are gone; its type stays. */
export function withoutSlides(pkg: OoxmlPackage): void {
  keepSlides(pkg, () => false);
}

/** A template package emptied of slides and typed as a presentation: slides are appended to it. */
export function emptyDeckFromTemplate(result: OoxmlPackage): void {
  withoutSlides(result);
  // A .potx's main part is typed as a template; the result is a presentation.
  removeOverride(result, PRESENTATION);
  result.ensureOverride(
    PRESENTATION,
    "application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"
  );
}

/** List a slide part (already written with its relationships) in the presentation, last. */
function registerSlide(result: OoxmlPackage, slidePart: string): void {
  ensureType(
    result,
    slidePart,
    "application/vnd.openxmlformats-officedocument.presentationml.slide+xml"
  );
  const rid = result.addRelationship(PRESENTATION, REL_SLIDE, relative(PRESENTATION, slidePart));
  const presentation = result.text(PRESENTATION) ?? "";
  const nextId =
    Math.max(255, ...slideListEntries(parseXml(presentation)).map((entry) => Number(entry.id))) + 1;
  result.setText(
    PRESENTATION,
    presentation.replace("</p:sldIdLst>", `<p:sldId id="${nextId}" r:id="${rid}"/></p:sldIdLst>`)
  );
}

/** Append a slide of its own XML on a layout of the package; returns the slide's part name. */
export function appendSlide(result: OoxmlPackage, slideXml: string, layoutPart: string): string {
  const slide = freeName(result, "ppt/slides/slide1.xml");
  result.setText(slide, slideXml);
  result.setText(
    result.relsPath(slide),
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="${relative(slide, layoutPart)}"/></Relationships>`
  );
  registerSlide(result, slide);
  return slide;
}

export interface TemplateSlideChoice {
  /** The `cSld` name of the template layout this slide sits on; absent or unknown: the blank layout. */
  layout?: string;
  /** Keep the slide's own background picture instead of letting the master show. */
  keepBackground?: boolean;
}

export interface TemplateMasterOptions {
  /** Per slide, in order. */
  slides?: ReadonlyArray<TemplateSlideChoice | undefined>;
  /** Scale both axes by the smaller ratio and centre the slide, instead of stretching each axis. */
  fit?: boolean;
  /** Slides on a layout of their own fill its placeholders: a slide-number placeholder the slide declares none of is added, as a field; a declared one without an index takes the layout's. */
  layoutPlaceholders?: boolean;
}

export interface TemplateMasterOutcome {
  layout: string;
  slides: number;
  scaled: boolean;
  /** One-based slides whose named layout the template does not have: they sit on the blank layout. */
  unmatched: number[];
}

/** Rebuild `generated` (a .pptx Mokun wrote) on the masters of `template`; returns the new bytes. */
export async function applyPptxTemplateMaster(
  generated: Uint8Array,
  template: Uint8Array,
  options: TemplateMasterOptions = {}
): Promise<{ bytes: Buffer; outcome: TemplateMasterOutcome }> {
  const source = await OoxmlPackage.open(generated);
  const result = await OoxmlPackage.open(template);
  const used = layoutsInUse(result);
  emptyDeckFromTemplate(result);
  const blank = chooseLayout(result, used);
  const named = templateLayoutParts(result);
  const unmatched: number[] = [];
  const layoutFor = (index: number): string => {
    const wanted = options.slides?.[index]?.layout;
    const found = wanted === undefined ? undefined : named.get(wanted);
    if (wanted !== undefined && found === undefined) unmatched.push(index + 1);
    return found ?? blank;
  };
  const from = slideSize(source);
  const to = slideSize(result);
  const rescale = options.fit ? fitSlide : stretchSlide;

  const copied = new Map<string, string>(); // source part → result part
  let resultNotesMaster =
    result.names().find((n) => /^ppt\/notesMasters\/notesMaster\d+\.xml$/.test(n)) ?? null;
  let notesMasterAdded = false;

  const copyPart = (
    part: string,
    wanted: string,
    contextSlide?: { source: string; result: string }
  ): string => {
    const existing = copied.get(part);
    if (existing) return existing;
    const target = freeName(result, wanted);
    copied.set(part, target);
    const isXml = /\.(xml|rels)$/i.test(part);
    let relXml = source.text(source.relsPath(part));
    for (const rel of rels(source, part)) {
      if (rel.external || !relXml) continue;
      const abs = resolve(part, rel.target);
      let mapped: string;
      if (rel.type.endsWith("/slideLayout")) mapped = blank;
      else if (contextSlide && abs === contextSlide.source) mapped = contextSlide.result;
      else if (rel.type === REL_NOTES_MASTER) {
        if (!resultNotesMaster) {
          resultNotesMaster = copyPart(abs, "ppt/notesMasters/notesMaster1.xml");
          notesMasterAdded = true;
        }
        mapped = resultNotesMaster;
      } else
        mapped = copyPart(
          abs,
          path.posix.join(path.posix.dirname(abs), path.posix.basename(abs)),
          contextSlide
        );
      relXml = relXml.replace(`Target="${rel.target}"`, `Target="${relative(target, mapped)}"`);
    }
    // XML parts as text (their relationships were rewritten above); media and embedded workbooks byte-exact.
    if (isXml) result.setText(target, source.text(part) ?? "");
    else {
      const bytes = source.bytes(part);
      if (bytes) result.setBytes(target, bytes);
    }
    if (relXml) result.setText(result.relsPath(target), relXml);
    ensureType(result, target, contentTypeOf(source, part));
    return target;
  };

  const order = rels(source, PRESENTATION).filter((r) => r.type === REL_SLIDE);
  const ids = slideListEntries(parseXml(source.text(PRESENTATION) ?? "")).map((entry) => entry.rId);
  const slides = ids
    .map((id) => order.find((r) => r.id === id))
    .filter((r): r is Rel => Boolean(r));
  // A link to a later slide names its part before that slide is written.
  for (const [i, rel] of slides.entries()) {
    copied.set(resolve(PRESENTATION, rel.target), `ppt/slides/slide${i + 1}.xml`);
  }
  for (const [i, rel] of slides.entries()) {
    const sourceSlide = resolve(PRESENTATION, rel.target);
    const resultSlide = copied.get(sourceSlide)!;
    const layout = layoutFor(i);
    const withBackground = options.slides?.[i]?.keepBackground
      ? (source.text(sourceSlide) ?? "")
      : (source.text(sourceSlide) ?? "").replace(/<p:bg>[\s\S]*?<\/p:bg>/, "");
    const scaled = rescale(withBackground, from, to);
    result.setText(
      resultSlide,
      options.layoutPlaceholders && !options.slides?.[i]?.keepBackground
        ? withLayoutPlaceholders(scaled, result.text(layout) ?? "", i + 1)
        : scaled
    );
    let relXml = source.text(source.relsPath(sourceSlide)) ?? "";
    for (const child of rels(source, sourceSlide)) {
      if (child.external) continue;
      const abs = resolve(sourceSlide, child.target);
      const mapped = child.type.endsWith("/slideLayout")
        ? layout
        : copyPart(abs, abs, { source: sourceSlide, result: resultSlide });
      relXml = relXml.replace(
        `Target="${child.target}"`,
        `Target="${relative(resultSlide, mapped)}"`
      );
    }
    result.setText(result.relsPath(resultSlide), relXml);
    registerSlide(result, resultSlide);
  }
  if (notesMasterAdded && resultNotesMaster) registerNotesMaster(result, resultNotesMaster);
  carrySections(source, result);
  carryDocumentProperties(source, result);
  const sx = to.cx / from.cx;
  const sy = to.cy / from.cy;
  return {
    bytes: result.toBuffer(),
    outcome: {
      layout: path.posix.basename(blank),
      slides: slides.length,
      scaled: Math.abs(sx - 1) > 0.001 || Math.abs(sy - 1) > 0.001,
      unmatched
    }
  };
}

/** List a notes master the template lacked (copied from the generated deck) in the presentation. */
function registerNotesMaster(result: OoxmlPackage, notesMaster: string): void {
  const presentation = result.text(PRESENTATION) ?? "";
  if (/<p:notesMasterIdLst>/.test(presentation)) return;
  const rid = result.addRelationship(
    PRESENTATION,
    REL_NOTES_MASTER,
    relative(PRESENTATION, notesMaster)
  );
  result.setText(
    PRESENTATION,
    (result.text(PRESENTATION) ?? presentation).replace(
      "</p:sldMasterIdLst>",
      `</p:sldMasterIdLst><p:notesMasterIdLst><p:notesMasterId r:id="${rid}"/></p:notesMasterIdLst>`
    )
  );
}
