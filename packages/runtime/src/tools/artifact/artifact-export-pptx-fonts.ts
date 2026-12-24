/**
 * The fonts a deck's text uses, embedded in its PowerPoint file: one
 * Embedded OpenType part per typeface slot under `ppt/fonts/` (content type
 * `application/x-fontdata`, relationship type `…/relationships/font` from
 * `presentation.xml.rels`), listed in `<p:embeddedFontLst>` after `<p:notesSz>`
 * (ECMA-376 Part 1, CT_Presentation sequence) with `embedTrueTypeFonts` on. The
 * typeface registered is the name the text runs already carry, so the runs
 * need no change; `font-embed-prepare.ts` renamed the face to match. Which
 * fonts: `deck-font-collect.ts`.
 */

import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from "fflate";

import { escapeXml } from "../document/xml-lite.js";
import type { DeckFonts, EmbeddedFontPart } from "../deck/deck-font-collect.js";

const FONT_RELATIONSHIP =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships/font";
const FONT_CONTENT_TYPE = "application/x-fontdata";

const SLOT_ELEMENTS = [
  [false, false, "regular"],
  [true, false, "bold"],
  [false, true, "italic"],
  [true, true, "boldItalic"]
] as const;

/** One `<p:embeddedFont>` per family, its slots in schema order (regular, bold, italic, boldItalic). */
function embeddedFontList(
  parts: readonly EmbeddedFontPart[],
  partName: (part: EmbeddedFontPart) => string
): string {
  const families = new Map<string, EmbeddedFontPart[]>();
  for (const part of parts) {
    const key = part.family.toLowerCase();
    families.set(key, [...(families.get(key) ?? []), part]);
  }
  const entries = [...families.values()].map((own) => {
    const slots = SLOT_ELEMENTS.flatMap(([bold, italic, element]) => {
      const part = own.find((candidate) => candidate.bold === bold && candidate.italic === italic);
      return part ? [`<p:${element} r:id="${partName(part)}"/>`] : [];
    });
    return `<p:embeddedFont><p:font typeface="${escapeXml(own[0]!.family)}"/>${slots.join("")}</p:embeddedFont>`;
  });
  return entries.join("");
}

/** Typefaces a package already embeds (a template that carries its own fonts), lower-cased. */
function embeddedFamilies(presentation: string): Set<string> {
  return new Set(
    [...presentation.matchAll(/<p:embeddedFont>\s*<p:font\b[^>]*\btypeface="([^"]*)"/g)].map(
      (match) => match[1]!.toLowerCase()
    )
  );
}

/** Adds the list to `<p:presentation>`: into one that exists, else after `notesSz` (`sldSz` when a template has none). */
function withFontList(presentation: string, entries: string): string {
  const list = `<p:embeddedFontLst>${entries}</p:embeddedFontLst>`;
  const flagged = /\bembedTrueTypeFonts="/.test(presentation)
    ? presentation.replace(/\bembedTrueTypeFonts="[^"]*"/, 'embedTrueTypeFonts="1"')
    : presentation.replace(/<p:presentation\b/, '<p:presentation embedTrueTypeFonts="1"');
  if (flagged.includes("</p:embeddedFontLst>")) {
    return flagged.replace("</p:embeddedFontLst>", `${entries}</p:embeddedFontLst>`);
  }
  if (/<p:notesSz\b[^>]*\/>/.test(flagged)) {
    return flagged.replace(/(<p:notesSz\b[^>]*\/>)/, `$1${list}`);
  }
  // The schema requires notesSz before the list; 6858000 x 9144000 is PowerPoint's own default.
  return flagged.replace(/(<p:sldSz\b[^>]*\/>)/, `$1<p:notesSz cx="6858000" cy="9144000"/>${list}`);
}

/** The PPTX with `parts` embedded; the same bytes when there is nothing to embed. */
export function embedFontsInPptx(pptx: Buffer, parts: readonly EmbeddedFontPart[]): Buffer {
  if (parts.length === 0) return pptx;
  const files = unzipSync(new Uint8Array(pptx));
  const known = embeddedFamilies(strFromU8(files["ppt/presentation.xml"] ?? new Uint8Array()));
  const fresh = parts.filter((part) => !known.has(part.family.toLowerCase()));
  if (fresh.length === 0) return pptx;
  const taken = Object.keys(files).flatMap(
    (name) => /^ppt\/fonts\/font(\d+)\./.exec(name)?.[1] ?? []
  );
  const first = Math.max(0, ...taken.map(Number)) + 1;
  const names = new Map(fresh.map((part, at) => [part, `font${first + at}`] as const));
  const relationshipId = (part: EmbeddedFontPart): string => `rIdFont${names.get(part)!.slice(4)}`;
  const out: Zippable = {};
  for (const [name, bytes] of Object.entries(files)) {
    let text: string | undefined;
    if (name === "[Content_Types].xml") {
      const types = strFromU8(bytes);
      text = /Extension="fntdata"/i.test(types)
        ? types
        : types.replace(
            /(<Types\b[^>]*>)/,
            `$1<Default Extension="fntdata" ContentType="${FONT_CONTENT_TYPE}"/>`
          );
    } else if (name === "ppt/_rels/presentation.xml.rels") {
      const relationships = fresh
        .map(
          (part) =>
            `<Relationship Id="${relationshipId(part)}" Type="${FONT_RELATIONSHIP}" Target="fonts/${names.get(part)}.fntdata"/>`
        )
        .join("");
      text = strFromU8(bytes).replace("</Relationships>", `${relationships}</Relationships>`);
    } else if (name === "ppt/presentation.xml") {
      text = withFontList(
        strFromU8(bytes).replace(/(<p:presentation\b[^>]*?)\s+saveSubsetFonts="[^"]*"/, "$1"),
        embeddedFontList(fresh, relationshipId)
      );
    }
    out[name] =
      text === undefined
        ? [bytes, { level: name.startsWith("ppt/media/") ? 0 : 6 }]
        : [strToU8(text), { level: 6 }];
  }
  for (const part of fresh)
    out[`ppt/fonts/${names.get(part)}.fntdata`] = [new Uint8Array(part.eot), { level: 6 }];
  return Buffer.from(zipSync(out));
}

/** `missing-fonts` names for the export note: each once, in first-seen order. */
export const missingFontFamilies = (fonts: Pick<DeckFonts, "missing">): string[] => [
  ...new Set(fonts.missing.map((entry) => entry.family))
];
