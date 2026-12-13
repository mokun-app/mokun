/**
 * What the page shows, measured inside it for the `probePaint` request: the
 * facts `isDesignPagePainted` decides on. Mac's `DesignPaintProbe.script`
 * measures the same.
 */

import {
  DESIGN_PAINT_SCAN_LIMIT,
  DESIGN_PAINT_VISIBLE_CAP,
  type DesignPaintReport
} from "./protocol.js";

const SKIPPED = new Set([
  "SCRIPT",
  "STYLE",
  "LINK",
  "META",
  "TEMPLATE",
  "NOSCRIPT",
  "BR",
  "TITLE",
  "HEAD"
]);

/**
 * How long a hidden frame (which gets no animation frames) is waited for before the report is
 * taken anyway.
 * @provenance cap
 */
const HIDDEN_FRAME_FALLBACK_MS = 200;

/** The report after two animation frames (a timer stands in where a hidden frame gets none). */
export async function measurePaint(win: Window): Promise<DesignPaintReport> {
  await new Promise<void>((resolve) => {
    const timer = win.setTimeout(resolve, HIDDEN_FRAME_FALLBACK_MS);
    win.requestAnimationFrame(() =>
      win.requestAnimationFrame(() => {
        win.clearTimeout(timer);
        resolve();
      })
    );
  });
  const doc = win.document;
  const body = doc.body;
  if (!body) return { state: doc.readyState, visible: 0, text: 0 };
  let visible = 0;
  const all = body.querySelectorAll("*");
  for (
    let index = 0;
    index < all.length && index < DESIGN_PAINT_SCAN_LIMIT && visible < DESIGN_PAINT_VISIBLE_CAP;
    index += 1
  ) {
    const element = all[index]!;
    if (SKIPPED.has(element.tagName)) continue;
    const box = element.getBoundingClientRect();
    if (box.width < 1 || box.height < 1) continue;
    const style = win.getComputedStyle(element);
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0)
      continue;
    visible += 1;
  }
  return { state: doc.readyState, visible, text: (body.innerText || "").trim().length };
}
