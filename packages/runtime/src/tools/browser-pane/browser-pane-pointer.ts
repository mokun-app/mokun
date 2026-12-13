/**
 * Pointer actions on the active pane page beyond a plain click: hover, drag
 * and a click with options. Like every pane action they answer
 * `{ ok: false, error }` instead of throwing, and a success carries the same
 * `label` / `detail` an ordinary click does (what was hit, how the page looks
 * after — see `answerAction` in `browser-pane-act-support.ts`).
 *
 * Contract
 * - `hoverTarget`: move the pointer onto the target (a ref / role+name / text /
 *   selector resolves to the element's center after scrolling it into view; x+y
 *   is a viewport point) and let hover effects settle. Label `Hovered <target>`.
 * - `dragTarget`: press on `from`, move to `to` in steps, release; works for
 *   HTML5 drag-and-drop as well as pointer-driven sliders and sortable lists.
 *   Label `Dragged <from> to <to>`.
 * - `clickWithOptions`: `clickTarget` with `options.button`, `options.count`
 *   (double / triple click) and `options.modifiers` held during the click.
 *
 * Failure messages the model sees: a missing target or a ref that is gone use
 * the sentences of `resolveBrowserPaneTarget`; a click that something covers
 * uses `explainActionFailure` ("Click failed: … Why: …"); a drag adds which end
 * failed ("Drag failed at the start / the drop point: …").
 */

import type { Locator, Page } from "playwright";
import type { PaneActionOutcome } from "./browser-pane-actions.js";
import {
  answerAction,
  locateTarget,
  resolutionNote,
  type LocatedTarget
} from "./browser-pane-act-support.js";
import { withPaneDeadline } from "./browser-pane-deadline.js";
import { announceIntent } from "./browser-pane-intent.js";
import { explainActionFailure } from "./browser-pane-failure.js";
import { withSettledActivity } from "./browser-pane-settle.js";
import { conciseError } from "./browser-pane-text.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import type {
  BrowserPaneClickOptions,
  BrowserPaneTarget,
  BrowserPaneViewport
} from "./browser-pane-types.js";

type ClickButton = "left" | "right" | "middle";
type Modifier = "Alt" | "Control" | "Meta" | "Shift";

const MODIFIERS: readonly string[] = ["Alt", "Control", "Meta", "Shift"];

/**
 * Pointer distance of one step of a drag. A pointer library arms a drag after
 * a few pixels of movement and may react to one neighbour per event (a list that
 * swaps with the row it enters), so the path has to be walked, not jumped; a
 * step is below the height of a compact list row.
 * @provenance design
 */
const DRAG_STEP_PX = 12;

/**
 * Fewest and most intermediate moves of one drag: a short drag still crosses an
 * activation threshold, a long one costs a CDP round trip per step.
 * @provenance design
 */
const DRAG_STEPS = { min: 6, max: 60 } as const;

/**
 * Pause after pressing and before releasing: two frames at 60 Hz, so a page
 * that reacts to the press in `requestAnimationFrame` has laid out the drag
 * before the pointer moves on.
 * @provenance derived
 */
const DRAG_FRAME_MS = 34;

interface Point {
  x: number;
  y: number;
}

function clickVerb(button: ClickButton, count: number): string {
  if (button === "right") return "Right-clicked";
  if (button === "middle") return "Middle-clicked";
  return count === 2 ? "Double-clicked" : count >= 3 ? "Triple-clicked" : "Clicked";
}

function clickLabel(
  button: ClickButton,
  count: number,
  modifiers: readonly Modifier[],
  target: string
): string {
  const held = modifiers.length > 0 ? ` with ${modifiers.join("+")} held` : "";
  const repeat = button !== "left" && count > 1 ? ` ${count} times` : "";
  return `${clickVerb(button, count)} ${target}${repeat}${held}`;
}

export async function hoverTarget(
  page: Page,
  target: BrowserPaneTarget,
  viewport: BrowserPaneViewport
): Promise<PaneActionOutcome> {
  const located = await locateTarget(page, target, viewport);
  if ("error" in located) return { ok: false, error: located.error };
  const { resolved } = located;
  await announceIntent("hover", resolved, viewport);
  try {
    await withSettledActivity(page, () =>
      resolved.kind === "point"
        ? page.mouse.move(resolved.x, resolved.y)
        : withPaneDeadline("action", (timeout) => resolved.locator.hover({ timeout }))
    );
  } catch (error) {
    return { ok: false, error: explainActionFailure("Hover failed", error, conciseError(error)) };
  }
  return answerAction(
    page,
    `Hovered ${located.label}`,
    resolved.kind === "locator" ? resolved.locator : undefined,
    resolutionNote(located)
  );
}

export async function clickWithOptions(
  page: Page,
  target: BrowserPaneTarget,
  options: BrowserPaneClickOptions,
  viewport: BrowserPaneViewport
): Promise<PaneActionOutcome> {
  const located = await locateTarget(page, target, viewport);
  if ("error" in located) return { ok: false, error: located.error };
  const { resolved } = located;
  await announceIntent("click", resolved, viewport);
  const button: ClickButton = options.button ?? "left";
  const count = Math.max(1, Math.min(3, Math.floor(options.count ?? 1)));
  const modifiers = (options.modifiers ?? []).filter((name): name is Modifier =>
    MODIFIERS.includes(name)
  );
  try {
    await withSettledActivity(page, () =>
      resolved.kind === "point"
        ? clickAtPoint(page, resolved, { button, clickCount: count }, modifiers)
        : withPaneDeadline("action", (timeout) =>
            resolved.locator.click({ button, clickCount: count, modifiers, timeout })
          )
    );
  } catch (error) {
    return { ok: false, error: explainActionFailure("Click failed", error, conciseError(error)) };
  }
  return answerAction(
    page,
    clickLabel(button, count, modifiers, located.label),
    resolved.kind === "locator" ? resolved.locator : undefined,
    resolutionNote(located)
  );
}

/** A click at a viewport point with `modifiers` held, released even when the click throws. */
async function clickAtPoint(
  page: Page,
  point: Point,
  click: { button: ClickButton; clickCount: number },
  modifiers: readonly Modifier[]
): Promise<void> {
  const held: Modifier[] = [];
  try {
    for (const modifier of modifiers) {
      await page.keyboard.down(modifier);
      held.push(modifier);
    }
    await page.mouse.click(point.x, point.y, click);
  } finally {
    for (const modifier of held.reverse()) {
      await page.keyboard.up(modifier).catch((error: unknown) => {
        noteSuppressedError("browser-pane-pointer.release-modifier", error, "best-effort");
      });
    }
  }
}

/** Which end of a drag failed. */
type DragEnd = "start" | "drop point";

class DragEndFailure extends Error {
  constructor(
    readonly end: DragEnd,
    readonly failure: unknown
  ) {
    super(conciseError(failure));
  }
}

async function atEnd<T>(end: DragEnd, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw new DragEndFailure(end, error);
  }
}

/** The viewport point to drop on: a point as given, an element's center once scrolled into view. */
async function dropPoint(located: LocatedTarget): Promise<Point> {
  const { resolved } = located;
  if (resolved.kind === "point") return resolved;
  const locator: Locator = resolved.locator;
  await withPaneDeadline("action", (timeout) => locator.scrollIntoViewIfNeeded({ timeout }));
  const box = await withPaneDeadline("action", (timeout) => locator.boundingBox({ timeout }));
  if (!box || box.width <= 0 || box.height <= 0) {
    throw new Error("the element is not visible (hidden, collapsed or zero-sized)");
  }
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Press the pointer on the start: hover (with the usual actionability checks), then button down. */
async function pressOn(page: Page, start: LocatedTarget): Promise<Point> {
  const { resolved } = start;
  if (resolved.kind === "point") {
    await page.mouse.move(resolved.x, resolved.y);
  } else {
    await withPaneDeadline("action", (timeout) => resolved.locator.hover({ timeout }));
  }
  const origin = await dropPoint(start);
  await page.mouse.down();
  return origin;
}

function stepsBetween(from: Point, to: Point): number {
  const steps = Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / DRAG_STEP_PX);
  return Math.max(DRAG_STEPS.min, Math.min(DRAG_STEPS.max, steps));
}

/** Walk the held pointer to `to`; the drop point is measured again once the drag has changed the layout. */
async function carryTo(page: Page, from: Point, end: LocatedTarget): Promise<void> {
  await page.waitForTimeout(DRAG_FRAME_MS);
  const aimed = await atEnd("drop point", () => dropPoint(end));
  await page.mouse.move(aimed.x, aimed.y, { steps: stepsBetween(from, aimed) });
  await page.waitForTimeout(DRAG_FRAME_MS);
  const settled = await atEnd("drop point", () => dropPoint(end));
  if (Math.hypot(settled.x - aimed.x, settled.y - aimed.y) > 1) {
    await page.mouse.move(settled.x, settled.y, { steps: stepsBetween(aimed, settled) });
    await page.waitForTimeout(DRAG_FRAME_MS);
  }
}

async function dragBetween(page: Page, start: LocatedTarget, end: LocatedTarget): Promise<void> {
  const origin = await atEnd("start", () => pressOn(page, start));
  try {
    await carryTo(page, origin, end);
  } finally {
    await page.mouse.up().catch((error: unknown) => {
      noteSuppressedError("browser-pane-pointer.release-drag", error, "best-effort");
    });
  }
}

export async function dragTarget(
  page: Page,
  from: BrowserPaneTarget,
  to: BrowserPaneTarget,
  viewport: BrowserPaneViewport
): Promise<PaneActionOutcome> {
  const start = await locateTarget(page, from, viewport);
  if ("error" in start) return { ok: false, error: `Drag failed at the start: ${start.error}` };
  const end = await locateTarget(page, to, viewport);
  if ("error" in end) return { ok: false, error: `Drag failed at the drop point: ${end.error}` };
  await announceIntent("drag", start.resolved, viewport, end.resolved);
  try {
    await withSettledActivity(page, () => dragBetween(page, start, end));
  } catch (error) {
    if (!(error instanceof DragEndFailure)) {
      return { ok: false, error: explainActionFailure("Drag failed", error, conciseError(error)) };
    }
    return {
      ok: false,
      error: explainActionFailure(
        `Drag failed at the ${error.end}`,
        error.failure,
        conciseError(error.failure)
      )
    };
  }
  return answerAction(
    page,
    `Dragged ${start.label} to ${end.label}`,
    undefined,
    resolutionNote(start),
    resolutionNote(end)
  );
}
