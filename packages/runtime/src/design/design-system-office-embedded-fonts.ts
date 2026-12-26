import { unescapeXml, type OoxmlPackage } from "../tools/office-edit/ooxml-package.js";
import { rels, targetOf } from "../tools/office-edit/pptx-package-graph.js";
import { MAX_EMBEDDED_FONT_BYTES } from "../tools/deck/deck-font-collect.js";
import { parseEot } from "../tools/font-eot.js";
import { embeddingInstallable } from "../tools/font-embed-prepare.js";
import { detectFontFormat, parseSfnt, readEmbeddingBits } from "../tools/font-sfnt.js";
import { fontFileSlug } from "./design-system-font-download.js";
import { designWarning, type DesignWarning } from "./design-warning.js";

/**
 * The fonts a PowerPoint package embeds (`p:embeddedFontLst`, one
 * `ppt/fonts/*.fntdata` per regular / bold / italic / bold italic slot),
 * written as design-system font files: `fonts/<family>-<style>.<ext>`, each
 * declared by `tokens.json` (`type.fonts`) and so by an `@font-face` in
 * `tokens.css`. A file is written only when the font's own embedding
 * permission (`OS/2` `fsType`) allows installing it — installable embedding,
 * none of the restricted, preview-and-print, editable or bitmap-only bits;
 * otherwise the family is named in a warning. A `.fntdata` is Embedded
 * OpenType (`tools/font-eot.ts` reads the uncompressed and the XOR-masked
 * kinds) or a plain sfnt; MicroType Express compression is not decoded and
 * is warned about the same way.
 */

export interface EmbeddedFace {
  family: string;
  /** CSS `font-weight`. */
  weight: "400" | "700";
  style: "normal" | "italic";
  /** Relative to the design-system folder (`fonts/<family>-<style>.ttf`). */
  file: string;
}

export interface EmbeddedFonts {
  files: Map<string, Uint8Array>;
  faces: EmbeddedFace[];
  /** Families the package embeds but whose font file could not be written. */
  skipped: string[];
  warnings: DesignWarning[];
}

const PRESENTATION = "ppt/presentation.xml";
const SLOTS = [
  { element: "regular", name: "regular", bold: false, italic: false },
  { element: "bold", name: "bold", bold: true, italic: false },
  { element: "italic", name: "italic", bold: false, italic: true },
  { element: "boldItalic", name: "bolditalic", bold: true, italic: true }
] as const;

type Decoded = { font: Buffer; ext: "ttf" | "otf" } | { refused: "restricted" | "unsupported" };

/** The font a `.fntdata` holds, when its permission lets a document install it. */
function decode(bytes: Uint8Array): Decoded {
  const raw = Buffer.from(bytes);
  const unwrapped = detectFontFormat(raw) === "sfnt" ? { font: raw } : parseEot(raw);
  if ("refused" in unwrapped) return { refused: "unsupported" };
  const parsed = parseSfnt(unwrapped.font);
  const fsType = parsed ? readEmbeddingBits(parsed.tables) : null;
  if (!parsed || fsType === null) return { refused: "unsupported" };
  if (!embeddingInstallable(fsType)) return { refused: "restricted" };
  return { font: unwrapped.font, ext: parsed.tables.has("CFF ") ? "otf" : "ttf" };
}

/** `[family, slot → part]` of every `p:embeddedFont`, in file order. */
function embeddedList(pkg: OoxmlPackage): Array<{ family: string; slots: Map<string, string> }> {
  const xml = pkg.text(PRESENTATION) ?? "";
  const byId = new Map(rels(pkg, PRESENTATION).map((rel) => [rel.id, targetOf(PRESENTATION, rel)]));
  return [...xml.matchAll(/<p:embeddedFont>([\s\S]*?)<\/p:embeddedFont>/g)].flatMap((match) => {
    const family = /<p:font\b[^>]*\btypeface="([^"]+)"/.exec(match[1]!)?.[1];
    if (!family) return [];
    const slots = new Map<string, string>();
    for (const { element } of SLOTS) {
      const id = new RegExp(`<p:${element}\\b[^>]*\\br:id="([^"]+)"`).exec(match[1]!)?.[1];
      const part = id ? byId.get(id) : undefined;
      if (part) slots.set(element, part);
    }
    return [{ family: unescapeXml(family), slots }];
  });
}

/** The embedded fonts of a package as design-system files, with what could not be written. */
export function readEmbeddedFonts(pkg: OoxmlPackage): EmbeddedFonts {
  const out: EmbeddedFonts = { files: new Map(), faces: [], skipped: [], warnings: [] };
  let total = 0;
  for (const { family, slots } of embeddedList(pkg)) {
    let refused: "restricted" | "unsupported" | null = null;
    for (const slot of SLOTS) {
      const bytes = slots.has(slot.element) ? pkg.bytes(slots.get(slot.element)!) : null;
      if (!bytes) continue;
      const decoded = decode(bytes);
      if ("refused" in decoded) {
        refused ??= decoded.refused;
        continue;
      }
      total += decoded.font.length;
      if (total > MAX_EMBEDDED_FONT_BYTES) {
        refused ??= "unsupported";
        continue;
      }
      const file = `fonts/${fontFileSlug(family)}-${slot.name}.${decoded.ext}`;
      out.files.set(file, decoded.font);
      out.faces.push({
        family,
        weight: slot.bold ? "700" : "400",
        style: slot.italic ? "italic" : "normal",
        file
      });
    }
    if (refused) {
      out.skipped.push(family);
      out.warnings.push(
        designWarning(
          refused === "restricted" ? "font_embedding_restricted" : "font_embedding_unsupported",
          { family }
        )
      );
    }
  }
  return out;
}
