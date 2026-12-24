/**
 * The font files a rendered deck's text uses, made embeddable
 * (`artifact-export-pptx-fonts.ts`): the page lists the `@font-face` faces of
 * the deck's typefaces (`deck-font-faces-script.ts`), the plan picks one file
 * per regular / bold / italic / bold italic slot (`deck-font-plan.ts`), and
 * the bytes come through the render context, so the page's network policy
 * decides what may be fetched. A typeface with no `@font-face` is a system
 * font and not embedded; one that could not be embedded is reported by name.
 */

import { noteSuppressedError } from "../../utils/unknown-error.js";
import type { RenderNetwork } from "../browser-verify/render-network.js";
import type { RenderPage } from "../browser-verify/render-export.js";
import {
  DECK_FONT_FACES_SCRIPT,
  type DeckFontFacesArgs,
  type DeckFontFacesResult
} from "./deck-font-faces-script.js";
import { collectSlotUsage, planFonts, type SlotPlan } from "./deck-font-plan.js";
import type { DeckSlideText } from "./deck-slide-text-script.js";
import { prepareEmbeddedFont, type FontRefusal, type PreparedFont } from "../font-embed-prepare.js";

export interface EmbeddedFontPart {
  family: string;
  bold: boolean;
  italic: boolean;
  /** The Embedded OpenType a `.fntdata` part holds. */
  eot: Buffer;
}

/** `partial`: embedded, but the file lacks glyphs for characters the text uses. */
export type MissingFontReason = FontRefusal | "unloaded" | "unreadable" | "size" | "partial";

export interface DeckFonts {
  parts: EmbeddedFontPart[];
  /** Typefaces with at least one slot that could not be embedded, and why. */
  missing: Array<{ family: string; reason: MissingFontReason }>;
  /** Typefaces whose slot shows weights PowerPoint cannot tell apart. */
  mergedWeights: string[];
}

/**
 * Most bytes of font data one deck carries. A font is a few hundred
 * kilobytes (a full Latin family with its bold and italics, around two
 * megabytes); a CJK face runs to megabytes, so the cap keeps one deck's
 * embedded fonts from outweighing its slides.
 * @provenance cap
 */
export const MAX_EMBEDDED_FONT_BYTES = 24 * 1024 * 1024;
/**
 * Largest single font file read from the page.
 * @provenance cap
 */
const MAX_FONT_FILE_BYTES = 16 * 1024 * 1024;
/**
 * Rounds of "fetch the stylesheets the page could not read" (an import chain).
 * @provenance cap
 */
const MAX_SHEET_ROUNDS = 3;
const UNREADABLE_FORMATS = new Set(["embedded-opentype", "svg"]);

async function listFaces(
  page: RenderPage,
  network: RenderNetwork | null,
  families: string[]
): Promise<DeckFontFacesResult> {
  const sheets: DeckFontFacesArgs["sheets"] = [];
  const fetched = new Set<string>();
  let result: DeckFontFacesResult;
  for (let round = 0; ; round += 1) {
    const args: DeckFontFacesArgs = { families, sheets };
    result = await page.evaluate(`(${DECK_FONT_FACES_SCRIPT})(${JSON.stringify(args)})`);
    const pending = result.unreadable.filter((href) => !fetched.has(href));
    if (pending.length === 0 || round >= MAX_SHEET_ROUNDS || !network) return result;
    for (const href of pending) {
      fetched.add(href);
      const body = await network.fetchAdmitted(href, "stylesheet", {
        "user-agent": result.userAgent
      });
      if (body) sheets.push({ href, text: body.toString("utf8") });
    }
  }
}

/** A font file's bytes: a data URI as is, an address on the page's own origin through the page, any other through the render network. */
async function readFontFile(
  page: RenderPage,
  network: RenderNetwork | null,
  url: string,
  origin: string
): Promise<Buffer | null> {
  try {
    const data = /^data:[^,]*?(;base64)?,(.*)$/s.exec(url);
    if (data) {
      return Buffer.from(
        data[1] ? data[2]! : decodeURIComponent(data[2]!),
        data[1] ? "base64" : "latin1"
      );
    }
    if (new URL(url).origin === origin) {
      const base64: string | null = await page.evaluate(
        `fetch(${JSON.stringify(url)}).then((response) => response.ok ? response.arrayBuffer() : null).then((buffer) => buffer && btoa(Array.from(new Uint8Array(buffer), (byte) => String.fromCharCode(byte)).join("")))`
      );
      return base64 ? Buffer.from(base64, "base64") : null;
    }
    return (await network?.fetchAdmitted(url, "font")) ?? null;
  } catch (error) {
    noteSuppressedError("deck-font-collect.read", error, "best-effort");
    return null;
  }
}

/**
 * The font file for a slot. The subsets of one face are tried best first; the
 * first whose glyphs cover every character the slot's text uses wins. When none
 * does, the one covering most is embedded and the slot is `partial`: PowerPoint
 * falls back for the rest. A character no loaded subset has a glyph for was a
 * fallback in the browser too and does not count.
 */
async function embedSlot(
  page: RenderPage,
  network: RenderNetwork | null,
  slot: SlotPlan,
  origin: string
): Promise<{ eot: Buffer; partial: boolean } | { refused: MissingFontReason }> {
  let refused: MissingFontReason = "unreadable";
  const candidates: PreparedFont[] = [];
  const coversAll = (font: PreparedFont): boolean =>
    slot.codePoints.every((codePoint) => font.covers(codePoint));
  for (const face of slot.faces) {
    for (const source of face.urls) {
      if (UNREADABLE_FORMATS.has(source.format.toLowerCase())) continue;
      const bytes = await readFontFile(page, network, source.url, origin);
      if (!bytes || bytes.length > MAX_FONT_FILE_BYTES) continue;
      const prepared = await prepareEmbeddedFont({
        bytes,
        family: slot.family,
        bold: slot.bold,
        italic: slot.italic,
        weight: slot.weight
      });
      if (!("eot" in prepared)) {
        refused = prepared.refused;
        if (refused === "license") return { refused };
        continue;
      }
      candidates.push(prepared);
      break;
    }
    if (candidates.length > 0 && coversAll(candidates[candidates.length - 1]!)) break;
  }
  if (candidates.length === 0) return { refused };
  const reachable = slot.codePoints.filter((codePoint) =>
    candidates.some((font) => font.covers(codePoint))
  );
  const missed = (font: PreparedFont): number =>
    reachable.filter((codePoint) => !font.covers(codePoint)).length;
  const best = candidates.reduce((a, b) => (missed(b) < missed(a) ? b : a));
  return { eot: best.eot, partial: missed(best) > 0 };
}

/** The deck's webfonts, embeddable: read while the deck is still rendered in `page`. Fails open: an error leaves the deck without embedded fonts. */
export async function collectDeckFonts(
  page: RenderPage,
  network: RenderNetwork | null,
  slides: ReadonlyArray<DeckSlideText | null>
): Promise<DeckFonts> {
  const out: DeckFonts = { parts: [], missing: [], mergedWeights: [] };
  try {
    await fillDeckFonts(out, page, network, slides);
  } catch (error) {
    noteSuppressedError("deck-font-collect", error, "best-effort");
  }
  return out;
}

async function fillDeckFonts(
  out: DeckFonts,
  page: RenderPage,
  network: RenderNetwork | null,
  slides: ReadonlyArray<DeckSlideText | null>
): Promise<void> {
  const usage = collectSlotUsage(slides);
  if (usage.length === 0) return;
  const listed = await listFaces(page, network, [...new Set(usage.map((slot) => slot.family))]);
  const plan = planFonts(usage, listed.faces);
  out.mergedWeights = plan.mergedWeights;
  for (const family of plan.unloaded) out.missing.push({ family, reason: "unloaded" });
  let total = 0;
  for (const slot of plan.slots) {
    const embedded = await embedSlot(page, network, slot, listed.origin);
    if ("refused" in embedded) {
      out.missing.push({ family: slot.family, reason: embedded.refused });
    } else if (total + embedded.eot.length > MAX_EMBEDDED_FONT_BYTES) {
      out.missing.push({ family: slot.family, reason: "size" });
    } else {
      if (embedded.partial) out.missing.push({ family: slot.family, reason: "partial" });
      total += embedded.eot.length;
      out.parts.push({
        family: slot.family,
        bold: slot.bold,
        italic: slot.italic,
        eot: embedded.eot
      });
    }
  }
}
