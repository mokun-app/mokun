import { describe, expect, it, vi } from "vitest";
import type { Page } from "playwright";

import { deckResultInfo, openDeckSlide, probeDeck, type DeckProbe } from "./deck-sheet.js";
import { appendBrowserVerifyVisionMarker } from "./verify-vision.js";
import { parseToolVisionMarker } from "../tool-result-vision.js";
import type { ImageAttachment } from "../../image/types.js";

const DECK: DeckProbe = { slides: 12, width: 1920, height: 1080, api: true, live: true };

/** A page whose probe answers in order; `loads` counts the waits for the page's own `load`. */
function fakePage(probes: Array<Partial<DeckProbe> & { stage?: boolean }>) {
  const loads = vi.fn(async () => {});
  const queue = [...probes];
  const page = {
    evaluate: vi.fn(async () => queue.shift() ?? probes[probes.length - 1]),
    waitForLoadState: loads
  } as unknown as Page;
  return { page, loads };
}

describe("probeDeck", () => {
  it("waits for the page load while the stage script is in the markup but has not run", async () => {
    const { page, loads } = fakePage([
      { slides: 5, stage: true, api: false, live: false },
      { slides: 5, stage: true, api: true, live: true }
    ]);
    const deck = await probeDeck(page, 4_000);
    expect(loads).toHaveBeenCalledWith("load", { timeout: 4_000 });
    expect(deck?.api).toBe(true);
  });

  it("does not wait when the stage is ready, and a deck without a stage script is not waited for", async () => {
    const ready = fakePage([{ slides: 5, stage: true, api: true, live: true }]);
    expect((await probeDeck(ready.page, 4_000))?.slides).toBe(5);
    expect(ready.loads).not.toHaveBeenCalled();
    const plain = fakePage([{ slides: 5, stage: false, api: false, live: false }]);
    expect((await probeDeck(plain.page, 4_000))?.api).toBe(false);
    expect(plain.loads).not.toHaveBeenCalled();
  });

  it("is null for a page without slides", async () => {
    const { page } = fakePage([{ slides: 0, stage: false, api: false, live: false }]);
    expect(await probeDeck(page, 4_000)).toBeNull();
  });
});

describe("openDeckSlide / deckResultInfo", () => {
  it("reports a slide request the page cannot honour instead of dropping it", async () => {
    const { page } = fakePage([{}]);
    const none = await openDeckSlide(page, null, 3);
    expect(none.note).toContain("no deck");
    const stacked = await openDeckSlide(page, { ...DECK, api: false, live: false }, 3);
    expect(stacked).toMatchObject({ slides: 12 });
    expect(stacked.note).toContain("stacked");
  });

  it("reports the slide the stage showed", async () => {
    const page = { evaluate: vi.fn(async () => 4) } as unknown as Page;
    expect(await openDeckSlide(page, DECK, 99)).toEqual({ slides: 12, shown: 4 });
  });

  it("adds the sheets to the deck info, and nothing for a plain page", () => {
    expect(deckResultInfo(null, undefined, undefined)).toEqual({});
    expect(
      deckResultInfo(DECK, undefined, { paths: ["a-sheet-1.png", "a-sheet-2.png"], slides: 12 })
    ).toEqual({ deck: { slides: 12, sheet_slides: 12, sheets: 2 } });
  });
});

describe("appendBrowserVerifyVisionMarker", () => {
  const attach = async (sessionId: string, source: string): Promise<ImageAttachment> => ({
    id: `img-${source.length}-${source.slice(-7, -4)}`,
    sessionId,
    originalPath: source,
    tempPath: source,
    mimeType: "image/png",
    extension: ".png",
    sizeBytes: 1,
    width: 1984,
    height: 1520,
    createdAt: 0
  });

  it("attaches every contact sheet of a deck on the next vision turn", async () => {
    const out = await appendBrowserVerifyVisionMarker(
      "{}",
      ["/w/verify-1-sheet-1.png", "/w/verify-1-sheet-2.png"],
      { sessionId: "s1", attachImageFromPath: attach }
    );
    const { refs, text } = parseToolVisionMarker(out);
    expect(refs.map((r) => r.path)).toEqual(["/w/verify-1-sheet-1.png", "/w/verify-1-sheet-2.png"]);
    expect(text).toContain("verify-1-sheet-2.png");
  });

  it("keeps a single path working", async () => {
    const out = await appendBrowserVerifyVisionMarker("{}", "/w/verify-1.png", {
      sessionId: "s1",
      attachImageFromPath: attach
    });
    expect(parseToolVisionMarker(out).refs).toHaveLength(1);
  });
});
