/**
 * Which elements make a page wider than the screen. A width alone ("483 px
 * scroll width at 390 px") leaves the reader to guess the element; this names
 * the outermost boxes that reach past the right edge — the ones whose parent
 * still fits, so the width that breaks is set there — skipping boxes an
 * ancestor clips and fixed boxes, which never widen the page.
 */

/**
 * Elements named per view; the outermost few already point at the rule to fix.
 * @provenance cap
 */
export const OVERFLOW_CULPRITS_MAX = 3;

/** Evaluated in the page: `tag#id.class to <right edge> px` for each culprit, [] when nothing overflows. */
export const OVERFLOW_CULPRITS_SCRIPT = `(() => {
  const vw = window.innerWidth;
  const root = document.documentElement;
  if (!document.body || root.scrollWidth <= vw + 1) return [];
  const clipped = (el) => {
    for (let a = el.parentElement; a && a !== document.body && a !== root; a = a.parentElement) {
      if (getComputedStyle(a).overflowX !== "visible") return true;
    }
    return false;
  };
  const label = (el) =>
    el.tagName.toLowerCase() +
    (el.id ? "#" + el.id : "") +
    Array.from(el.classList).slice(0, 2).map((name) => "." + name).join("");
  const out = [];
  for (const el of document.body.querySelectorAll("*")) {
    const box = el.getBoundingClientRect();
    if (box.width === 0 || box.right <= vw + 1) continue;
    const parent = el.parentElement;
    if (parent && parent !== document.body && parent.getBoundingClientRect().right > vw + 1) continue;
    if (getComputedStyle(el).position === "fixed" || clipped(el)) continue;
    out.push(label(el) + " to " + Math.round(box.right + window.scrollX) + " px");
    if (out.length >= ${OVERFLOW_CULPRITS_MAX}) break;
  }
  return out;
})()`;

/** The culprits of the loaded page; [] when it fits or the page cannot be read. */
export async function readOverflowCulprits(page: {
  evaluate: (expression: string) => Promise<unknown>;
}): Promise<string[]> {
  const found = await page.evaluate(OVERFLOW_CULPRITS_SCRIPT);
  return Array.isArray(found)
    ? found.filter((entry): entry is string => typeof entry === "string")
    : [];
}
