import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

import { buildEot } from "../../../tools/font-eot.js";
import { parseSfnt, writeSfnt } from "../../../tools/font-sfnt.js";
import { para, sp, type DeckSpec } from "./build-slide-deck.js";

/**
 * Decks for the font tests: invented theme fonts, text runs that name
 * typefaces, and embedded fonts (`.fntdata`) made from an open-license font
 * that ships in the repo's dependencies (Liberation Sans) with the embedding
 * permission the test asks for.
 */

const require = createRequire(import.meta.url);
const LIBERATION = path.join(
  path.dirname(require.resolve("pdfjs-dist/package.json")),
  "standard_fonts"
);

/** How a `.fntdata` wraps the font. */
export type FntdataWrap = "eot" | "eot-xor" | "eot-compressed" | "sfnt";

// @provenance external
const EOT_FLAGS_AT = 12;
// @provenance external
const EOT_XOR_BYTE = 0x50;

/** A `.fntdata` of Liberation Sans with `fsType` as its `OS/2` embedding permission. */
export function fntdata(options: {
  fsType: number;
  bold?: boolean;
  wrap?: FntdataWrap;
}): Uint8Array {
  const file = readFileSync(
    path.join(LIBERATION, options.bold ? "LiberationSans-Bold.ttf" : "LiberationSans-Regular.ttf")
  );
  const parsed = parseSfnt(file)!;
  const os2 = Buffer.from(parsed.tables.get("OS/2")!);
  os2.writeUInt16BE(options.fsType, 8);
  const tables = new Map(parsed.tables).set("OS/2", os2);
  const font = writeSfnt(tables, parsed.version);
  const wrap = options.wrap ?? "eot";
  if (wrap === "sfnt") return font;
  const eot = buildEot(font, parseSfnt(font)!.tables)!;
  if (wrap === "eot-compressed")
    eot.writeUInt32LE(eot.readUInt32LE(EOT_FLAGS_AT) | 0x4, EOT_FLAGS_AT);
  if (wrap === "eot-xor") {
    eot.writeUInt32LE(eot.readUInt32LE(EOT_FLAGS_AT) | 0x10000000, EOT_FLAGS_AT);
    for (let at = eot.length - font.length; at < eot.length; at += 1) eot[at]! ^= EOT_XOR_BYTE;
  }
  return eot;
}

export const FONT_SLOTS = ["regular", "bold", "italic", "boldItalic"] as const;
export type FontSlot = (typeof FONT_SLOTS)[number];

export interface EmbeddedFamily {
  family: string;
  slots: Partial<Record<FontSlot, Uint8Array>>;
}

const BOX = { x: 609_600, y: 1_600_000, cx: 9_000_000, cy: 800_000 };

/** A heading (title placeholder) whose runs name `latin` (an `a:latin` element), or inherit. */
export const heading = (text: string, latin = ""): string =>
  sp({
    name: "Title 1",
    ph: { type: "title" },
    box: { ...BOX, y: 300_000 },
    paragraphs: para(text, latin ? { rPr: latin } : {})
  });

/** Body text in a plain text box, one run per entry; `latin` names the typeface (absent: inherited). */
export const bodyRuns = (runs: Array<{ text: string; latin?: string }>): string =>
  sp({
    name: "Body",
    box: BOX,
    paragraphs: runs.map((run) => para(run.text, run.latin ? { rPr: run.latin } : {})).join("")
  });

export const latin = (typeface: string, attributes = ""): string =>
  `<a:latin typeface="${typeface}"${attributes ? ` ${attributes}` : ""}/>`;

/** A deck with the given theme fonts (`<a:latin .../>` XML), slides and embedded fonts. */
export function fontDeck(options: {
  major?: string;
  minor?: string;
  slides?: string[];
  embedded?: EmbeddedFamily[];
}): DeckSpec {
  const parts: Record<string, Uint8Array> = {};
  const presentationRels: Array<[string, string, string]> = [];
  const lists = (options.embedded ?? []).map((entry, family) => {
    const slots = FONT_SLOTS.flatMap((slot, at) => {
      const bytes = entry.slots[slot];
      if (!bytes) return [];
      const id = `rIdFont${family}${at}`;
      parts[`ppt/fonts/font${family}${at}.fntdata`] = bytes;
      presentationRels.push([id, "font", `fonts/font${family}${at}.fntdata`]);
      return [`<p:${slot} r:id="${id}"/>`];
    });
    return `<p:embeddedFont><p:font typeface="${entry.family}"/>${slots.join("")}</p:embeddedFont>`;
  });
  return {
    layouts: [{ name: "Title and Content" }],
    slides: (options.slides ?? [""]).map((shapes) => ({ layout: 1, shapes })),
    ...(options.major || options.minor
      ? {
          themeFonts: {
            major: options.major ?? latin("Harbor Display"),
            minor: options.minor ?? latin("Harbor Text")
          }
        }
      : {}),
    parts,
    presentationRels,
    ...(lists.length > 0
      ? {
          presentationExtra: `<p:notesSz cx="6858000" cy="9144000"/><p:embeddedFontLst>${lists.join("")}</p:embeddedFontLst>`
        }
      : {})
  };
}
