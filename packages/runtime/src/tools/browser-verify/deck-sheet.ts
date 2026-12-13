/**
 * A deck page (`<div data-deck>` of `<section data-slide>`, design-pack stage `parts/deck-stage.html`) in
 * one look: the verify screenshot of a deck is numbered contact sheets of every slide, and `slide: N` opens
 * the deck at slide N. Slides are shown through the stage's own API (`window.mokunDeck`) once the stage is
 * ready, and tiled into a sheet on a second page of the same verify context — no second browser path.
 */

import type { BrowserContext, Page } from "playwright";

import { noteSuppressedError } from "../../utils/unknown-error.js";
import { DECK_CAPTURE_CHROME_CSS, FINISH_ANIMATIONS_SCRIPT, settleFonts } from "./render-page.js";
import type { BrowserVerifyDeckInfo } from "./types.js";

/**
 * Slides on one sheet: 3 × 4 tiles keep a sheet near the width a vision model reads without shrinking it further.
 * @provenance cap
 */
export const DECK_SHEET_MAX_SLIDES = 12;
/**
 * Sheets one run writes (and attaches); slides past them are reached with `slide`.
 * @provenance cap
 */
export const DECK_SHEET_MAX_SHEETS = 4;
/** @provenance design */
const DECK_SHEET_COLUMNS = 3;
/** @provenance design */
const DECK_SHEET_TILE_WIDTH = 640;
/** @provenance design */
const DECK_SHEET_GUTTER = 16;
/** @provenance design */
const DECK_SHEET_LABEL_HEIGHT = 24;
/** @provenance design */
const DECK_TILE_JPEG_QUALITY = 85;

/** What the loaded page says about itself as a deck. */
export interface DeckProbe {
  slides: number;
  width: number;
  height: number;
  /** The stage script ran: `window.mokunDeck` exists. */
  api: boolean;
  /** The stage shows one slide at a time (`html.deck-live`); otherwise the slides are stacked. */
  live: boolean;
}

const PROBE_SCRIPT = `(() => {
  const deck = document.querySelector("[data-deck]");
  const slides = deck ? [...deck.children].filter((el) => el.hasAttribute("data-slide")) : [];
  const style = deck ? getComputedStyle(deck) : null;
  return {
    slides: slides.length,
    width: (style && parseFloat(style.getPropertyValue("--deck-w"))) || 1920,
    height: (style && parseFloat(style.getPropertyValue("--deck-h"))) || 1080,
    stage: Boolean(document.querySelector("script[data-deck-stage]")),
    api: Boolean(window.mokunDeck),
    live: document.documentElement.classList.contains("deck-live")
  };
})()`;

async function readProbe(page: Page): Promise<(DeckProbe & { stage: boolean }) | null> {
  try {
    return await page.evaluate<DeckProbe & { stage: boolean }>(PROBE_SCRIPT);
  } catch (error) {
    noteSuppressedError("deck-sheet.readProbe", error, "probe");
    return null;
  }
}

/**
 * The deck on the loaded page, or null for any other page. A stage script the markup carries but
 * that has not run yet (a late or async script) is waited for by the page's own `load`, bounded by
 * the verify step timeout — the stage API is there when this returns.
 */
export async function probeDeck(page: Page, timeoutMs: number): Promise<DeckProbe | null> {
  let probe = await readProbe(page);
  if (probe && probe.slides > 0 && probe.stage && !probe.api) {
    await page.waitForLoadState("load", { timeout: timeoutMs }).catch((error: unknown) => {
      noteSuppressedError("deck-sheet.probeDeck", error, "best-effort");
    });
    probe = (await readProbe(page)) ?? probe;
  }
  return probe && probe.slides > 0 ? probe : null;
}

/** Show slide `n` (1-based, clamped by the stage) and return the slide the stage now shows. */
async function showSlide(page: Page, n: number): Promise<number | undefined> {
  const shown = await page.evaluate(
    `((n) => window.mokunDeck ? (window.mokunDeck.go(n), window.mokunDeck.index) : null)(${Math.trunc(n)})`
  );
  return typeof shown === "number" ? shown : undefined;
}

/** `slide: N` on the loaded page; what happened is reported, never silently dropped. */
export function openDeckSlide(
  page: Page,
  deck: DeckProbe | null,
  slide: number
): Promise<BrowserVerifyDeckInfo> {
  if (!deck) {
    return Promise.resolve({
      slides: 0,
      note: "slide ignored: the page has no deck (a [data-deck] element with [data-slide] children)."
    });
  }
  if (!deck.api) {
    return Promise.resolve({
      slides: deck.slides,
      note: "slide ignored: the deck stage script did not run, so the slides are stacked, not paged."
    });
  }
  return showSlide(page, slide).then((shown) => ({
    slides: deck.slides,
    ...(shown !== undefined ? { shown } : {})
  }));
}

/** The `deck` field of the run result: what `slide` did and what the sheets hold; none for a plain page. */
export function deckResultInfo(
  deck: DeckProbe | null,
  opened: BrowserVerifyDeckInfo | undefined,
  sheets: DeckSheets | undefined
): { deck?: BrowserVerifyDeckInfo } {
  if (!opened && !sheets) return {};
  return {
    deck: {
      ...(opened ?? { slides: deck?.slides ?? 0 }),
      ...(sheets ? { sheet_slides: sheets.slides, sheets: sheets.paths.length } : {})
    }
  };
}

function tileHtml(tiles: Array<{ number: number; jpeg: Buffer }>, deck: DeckProbe): string {
  const tileHeight = Math.round((DECK_SHEET_TILE_WIDTH * deck.height) / deck.width);
  const cells = tiles
    .map(
      ({ number, jpeg }) =>
        `<figure><figcaption>${number}</figcaption><div class="t"><img alt="" src="data:image/jpeg;base64,${jpeg.toString("base64")}"></div></figure>`
    )
    .join("");
  return `<!doctype html><meta charset="utf-8"><style>
html,body{margin:0;background:#161616}
.grid{display:grid;grid-template-columns:repeat(${DECK_SHEET_COLUMNS},${DECK_SHEET_TILE_WIDTH}px);gap:${DECK_SHEET_GUTTER}px;padding:${DECK_SHEET_GUTTER}px;width:max-content}
.t{position:relative;width:${DECK_SHEET_TILE_WIDTH}px;height:${tileHeight}px;background:#fff;outline:1px solid #555}
.t img{display:block;width:100%;height:100%;object-fit:contain}
figure{margin:0}
figcaption{height:${DECK_SHEET_LABEL_HEIGHT}px;color:#fff;font:600 20px/${DECK_SHEET_LABEL_HEIGHT}px system-ui,sans-serif}
</style><div class="grid">${cells}</div>`;
}

async function writeSheet(
  context: BrowserContext,
  deck: DeckProbe,
  tiles: Array<{ number: number; jpeg: Buffer }>,
  sheetPath: string
): Promise<void> {
  const sheetPage = await context.newPage();
  try {
    const width =
      DECK_SHEET_COLUMNS * DECK_SHEET_TILE_WIDTH + (DECK_SHEET_COLUMNS + 1) * DECK_SHEET_GUTTER;
    const tileHeight = Math.round((DECK_SHEET_TILE_WIDTH * deck.height) / deck.width);
    // The shot grows to the grid; one row is the least a sheet can be.
    await sheetPage.setViewportSize({
      width,
      height: tileHeight + DECK_SHEET_LABEL_HEIGHT + 2 * DECK_SHEET_GUTTER
    });
    await sheetPage.setContent(tileHtml(tiles, deck), { waitUntil: "load" });
    await sheetPage.screenshot({ path: sheetPath, fullPage: true });
  } finally {
    await sheetPage.close().catch((error: unknown) => {
      noteSuppressedError("deck-sheet.writeSheet", error, "best-effort");
    });
  }
}

export interface DeckSheets {
  paths: string[];
  /** Slides on the sheets: fewer than the deck's when the sheet cap cut it. */
  slides: number;
}

/**
 * Every slide of the deck as numbered tiles on contact sheets (`<base>-sheet-<n>.png`), the stage
 * paging through the slides and each slide finished (animations at their end) before its tile is taken.
 * Null when the stage cannot page the slides or a tile cannot be taken: the caller keeps the plain screenshot.
 */
export async function captureDeckSheets(
  page: Page,
  context: BrowserContext,
  deck: DeckProbe,
  basePath: string
): Promise<DeckSheets | null> {
  if (deck.live && !deck.api) return null;
  const count = Math.min(deck.slides, DECK_SHEET_MAX_SLIDES * DECK_SHEET_MAX_SHEETS);
  try {
    await page.addStyleTag({ content: DECK_CAPTURE_CHROME_CSS });
    await settleFonts(page);
    const tiles: Array<{ number: number; jpeg: Buffer }> = [];
    for (let number = 1; number <= count; number += 1) {
      if (deck.live) await showSlide(page, number);
      await page.evaluate(FINISH_ANIMATIONS_SCRIPT);
      const target = deck.live
        ? page.locator("[data-deck]").first()
        : page.locator("[data-deck] > [data-slide]").nth(number - 1);
      tiles.push({
        number,
        jpeg: await target.screenshot({ type: "jpeg", quality: DECK_TILE_JPEG_QUALITY })
      });
    }
    const paths: string[] = [];
    for (let from = 0; from < tiles.length; from += DECK_SHEET_MAX_SLIDES) {
      const sheetPath = `${basePath.replace(/\.png$/i, "")}-sheet-${paths.length + 1}.png`;
      await writeSheet(context, deck, tiles.slice(from, from + DECK_SHEET_MAX_SLIDES), sheetPath);
      paths.push(sheetPath);
    }
    return { paths, slides: count };
  } catch (error) {
    noteSuppressedError("deck-sheet.captureDeckSheets", error, "best-effort");
    return null;
  }
}
