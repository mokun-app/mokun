import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import type { BrowserVerifyPage } from "./evaluate.js";

interface SelectorProbe {
  /** Elements the selector matches; undefined when it is not a CSS selector. */
  count?: number;
  visible?: number;
  nearest: Array<{ role: string; text: string }>;
}

/** @provenance cap */
const NEAREST_CONTROLS = 3;

/** In-page: match count, how many are shown, and the controls whose id/class/text share words with the selector. */
function probeExpression(selector: string): string {
  return `(() => {
  const selector = ${JSON.stringify(selector)};
  const shown = (el) => {
    const box = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return box.width > 0 && box.height > 0 && style.visibility !== "hidden" && style.display !== "none";
  };
  let count, visible;
  try {
    const found = Array.from(document.querySelectorAll(selector));
    count = found.length;
    visible = found.filter(shown).length;
  } catch (error) { /* a Playwright engine selector (text=, role=) is not CSS */ }
  const words = (selector.toLowerCase().match(/[\\p{L}\\p{N}]{3,}/gu) ?? []);
  const controls = Array.from(document.querySelectorAll(
    'a[href], button, [role="button"], [role="tab"], [role="link"], input, textarea, select, summary'
  )).filter(shown);
  const describe = (el) => {
    const text = (el.getAttribute("aria-label") || el.innerText || el.value || el.placeholder || "").trim().replace(/\\s+/g, " ").slice(0, 40);
    const role = el.getAttribute("role") || (el.tagName === "A" ? "link" : el.tagName.toLowerCase());
    const haystack = [el.id, el.className && String(el.className), el.getAttribute("name"), text].join(" ").toLowerCase();
    return { role, text, score: words.filter((word) => haystack.includes(word)).length };
  };
  const nearest = controls.map(describe).filter((c) => c.role || c.text)
    .sort((a, b) => b.score - a.score).slice(0, ${NEAREST_CONTROLS})
    .map(({ role, text }) => ({ role, text }));
  return { count, visible, nearest };
})()`;
}

async function probeSelector(
  page: BrowserVerifyPage,
  selector: string
): Promise<SelectorProbe | undefined> {
  try {
    const raw = (await page.evaluate(probeExpression(selector))) as SelectorProbe | undefined;
    return raw && Array.isArray(raw.nearest) ? raw : undefined;
  } catch (error) {
    noteSuppressedError("selector-diagnosis.probe", error, "probe");
    return undefined;
  }
}

/** Playwright's message without its call log and code frame: the first line says what failed. */
function firstLine(message: string): string {
  return message.split("\n", 1)[0]!.trim();
}

/**
 * A failed click / fill, told in terms the model can act on: how many elements
 * the selector matched (and how many are shown), and the three controls on the
 * page that look most like what it was after.
 */
export async function explainSelectorFailure(
  page: BrowserVerifyPage,
  selector: string,
  error: unknown
): Promise<string> {
  const head = firstLine(unknownErrorMessage(error));
  const probe = await probeSelector(page, selector);
  if (!probe) return head;
  const matches =
    probe.count === undefined
      ? "selector is not plain CSS, so matches were not counted"
      : probe.count === 0
        ? "selector matches 0 elements"
        : `selector matches ${probe.count} element${probe.count === 1 ? "" : "s"}, ${probe.visible ?? 0} visible`;
  const controls = probe.nearest.map((c) => (c.text ? `${c.role} "${c.text}"` : c.role)).join(", ");
  return `${head} — ${matches}${controls ? `. Nearest controls: ${controls}` : ""}`;
}
