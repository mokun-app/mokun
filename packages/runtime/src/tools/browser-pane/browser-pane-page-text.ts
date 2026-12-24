/**
 * The rendered text of a page as a reader sees it: the main document, every
 * frame that takes up room (same-process or cross-origin), and open shadow
 * roots, which `innerText` does not enter. One script serves `read_text` and
 * the text `wait`, so both agree on what "visible text" is.
 */

import type { Frame, Page } from "playwright";
import { scaleToolBudget } from "../../utils/tool-call-context.js";
import { paneDeadlineMs } from "./browser-pane-deadline.js";
import { racePageRead } from "./browser-pane-page-state.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { settleBeforeRead } from "./browser-pane-settle.js";
import { capText } from "./browser-pane-text.js";
import { displayHostOf } from "./browser-pane-url.js";

/**
 * Model-facing page-text limits in Latin-character equivalents, sized for the
 * default window; {@link scaleToolBudget} scales them to the live one.
 * @provenance cap
 */
export const READ_TEXT_DEFAULT_CHARS = 6_000;
// @provenance cap
export const READ_TEXT_MAX_CHARS = 40_000;

/**
 * Most frames read for one page; later ones are dropped.
 * @provenance cap
 */
const FRAME_READ_MAX = 24;
/**
 * A frame narrower or shorter than this takes up no room a reader sees (a
 * tracking pixel, a collapsed container).
 * @provenance design
 */
const MIN_FRAME_SIDE_PX = 8;
/**
 * Most open shadow roots entered per document.
 * @provenance cap
 */
const SHADOW_ROOT_MAX = 500;

/**
 * Page script: the document's rendered text plus the text of each open shadow
 * root, folded into a boolean when `needle` is given (case- and
 * whitespace-insensitive). A string, because this compilation unit has no DOM
 * types.
 */
export function renderedTextScript(needle?: string): string {
  const folded = needle?.replace(/\s+/g, " ").trim().toLowerCase();
  return `(() => {
    const body = document.body;
    if (!body) return ${folded === undefined ? '""' : "false"};
    const parts = [body.innerText || ""];
    const seen = new Set();
    const shown = (el) => el.getClientRects().length > 0 || getComputedStyle(el).display === "contents";
    const enter = (root) => {
      for (const host of root.querySelectorAll("*")) {
        const shadow = host.shadowRoot;
        if (!shadow || seen.has(shadow) || seen.size >= ${SHADOW_ROOT_MAX}) continue;
        seen.add(shadow);
        for (const child of shadow.children) {
          if (child.localName !== "slot" && shown(child) && child.innerText) parts.push(child.innerText);
        }
        enter(shadow);
      }
    };
    enter(document);
    const text = parts.join("\\n");
    ${
      folded === undefined
        ? "return text;"
        : `return text.replace(/\\s+/g, " ").trim().toLowerCase().includes(${JSON.stringify(folded)});`
    }
  })()`;
}

/**
 * What `script` answers in `frame` within `ms`; undefined when the frame is
 * navigating, gone, blocked by a dialog or too slow.
 */
export async function frameValue<T>(
  frame: Frame,
  script: string,
  ms: number = paneDeadlineMs("read")
): Promise<T | undefined> {
  try {
    return await racePageRead(frame.evaluate<T>(script), ms);
  } catch (error) {
    noteSuppressedError("browser-pane-page-text.frame", error, "probe");
    return undefined;
  }
}

/** A frame a reader sees: it has a box of a real size and is not hidden. */
export async function takesRoom(frame: Frame): Promise<boolean> {
  try {
    const box = await racePageRead(
      frame.frameElement().then(async (element) => {
        const hidden = await element.evaluate(
          "(el) => getComputedStyle(el).visibility === 'hidden'"
        );
        return hidden ? null : await element.boundingBox();
      }),
      paneDeadlineMs("read")
    );
    return Boolean(box && box.width >= MIN_FRAME_SIDE_PX && box.height >= MIN_FRAME_SIDE_PX);
  } catch (error) {
    noteSuppressedError("browser-pane-page-text.takes-room", error, "probe");
    return false;
  }
}

function frameLabel(frame: Frame): string {
  return frame.name() || displayHostOf(frame.url()) || "unnamed";
}

/** The page's text: the main document, then one named block per frame that has any. */
export async function pageText(
  page: Page,
  maxChars: number | undefined
): Promise<{ text: string; truncated: boolean }> {
  await settleBeforeRead(page);
  const main = page.mainFrame();
  const script = renderedTextScript();
  const frames = page
    .frames()
    .filter((frame) => frame !== main)
    .slice(0, FRAME_READ_MAX);
  const [mainText, ...blocks] = await Promise.all([
    frameValue<string>(main, script),
    ...frames.map(async (frame) => {
      if (!(await takesRoom(frame))) return "";
      const text = (await frameValue<string>(frame, script))?.trim();
      return text ? `[frame ${frameLabel(frame)}]\n${text}` : "";
    })
  ]);
  if (mainText === undefined) {
    throw new Error(
      `The page did not answer within ${Math.round(paneDeadlineMs("read") / 1_000)} s.`
    );
  }
  const raw = [mainText, ...blocks].filter(Boolean).join("\n\n");
  const limit = Math.max(
    200,
    Math.min(
      scaleToolBudget(READ_TEXT_MAX_CHARS),
      maxChars ?? scaleToolBudget(READ_TEXT_DEFAULT_CHARS)
    )
  );
  return capText(raw.replace(/\n{3,}/g, "\n\n").trim(), limit);
}
