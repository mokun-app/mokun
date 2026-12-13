/**
 * Element picking on the active pane page over its CDP session: the element
 * under the pointer (viewport CSS px, through open shadow roots and
 * same-origin iframes) is outlined by a small overlay drawn into the page —
 * headless Chromium paints CDP `Overlay` highlights into neither screenshots
 * nor the screencast (measured 2026-10-07). The overlay is inert
 * (`pointer-events: none`, `aria-hidden`, closed shadow root, never hit by
 * `elementFromPoint`) and exists only while the user picks. A pick reads the
 * element's facts plus its computed accessibility role / name. Over an iframe
 * the main document cannot enter, the element inside it is found by
 * `browser-pane-pick-frames.ts`; the outline then lives in the document that
 * holds that element, and every document that was lit is cleared.
 */

import type { CDPSession } from "playwright";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import {
  DESIGN_PREVIEW_PAGE_COLORS,
  DESIGN_PREVIEW_PAGE_FUNCTIONS
} from "../design-preview-agent-bundle.generated.js";
import { isRecord } from "../../utils/unknown-record.js";
import {
  parsePickedElement,
  pickedElementSelector,
  type PickedElement
} from "./browser-pane-pick-reference.js";
import {
  boxInTop,
  frameOwnerChain,
  isFrameTag,
  pickState,
  resolveInnerTarget,
  type InnerTarget,
  type PickScope
} from "./browser-pane-pick-frames.js";

export type { PickScope } from "./browser-pane-pick-frames.js";

const OBJECT_GROUP = "mokun-browser-pane-pick";

/**
 * The page-side functions are the design preview agent's
 * (`design-preview-agent/page-functions.ts`), evaluated here by source — one
 * hit test, outline and description for the pane and the native preview.
 */
const PAGE = DESIGN_PREVIEW_PAGE_FUNCTIONS;
const HOVER_SLOT = "__mokunPickOverlay";
const COLORS = JSON.stringify(DESIGN_PREVIEW_PAGE_COLORS);

const ELEMENT_AT_POINT_EXPRESSION = `(function (x, y) {
  var hit = (${PAGE.hitTestPoint})(x, y);
  return hit ? hit.el : null;
})`;

/** Outline the element at a point (or hide the outline over empty space). */
const HIGHLIGHT_EXPRESSION = `(function (x, y) {
  return (${PAGE.drawElementOutline})(${JSON.stringify(HOVER_SLOT)}, (${PAGE.hitTestPoint})(x, y), true, ${COLORS});
})`;

/** Like the outline above, but leaves an iframe the page cannot enter to the frame walk. */
const HIGHLIGHT_OR_FRAME_EXPRESSION = `(function (x, y) {
  var hit = (${PAGE.hitTestPoint})(x, y);
  if (hit && (hit.el.localName === "iframe" || hit.el.localName === "frame")) return "frame";
  return (${PAGE.drawElementOutline})(${JSON.stringify(HOVER_SLOT)}, hit, true, ${COLORS});
})`;

/**
 * How long a hover waits for the frame walk before it outlines the iframe
 * itself; a slow frame never holds up the pointer moves behind it.
 * @provenance design
 */
const HOVER_FRAME_BUDGET_MS = 400;

const CLEAR_HIGHLIGHT_EXPRESSION = `(${PAGE.clearElementOutline})(${JSON.stringify(HOVER_SLOT)})`;

/** Runs with `this` = the picked element; returns plain facts (validated in Node). */
const DESCRIBE_ELEMENT_FUNCTION = `function () { return (${PAGE.describeElement})(this); }`;

async function elementObject(cdp: CDPSession, expression: string): Promise<string | null> {
  const evaluated = (await cdp.send("Runtime.evaluate", {
    expression,
    objectGroup: OBJECT_GROUP,
    returnByValue: false
  })) as { result?: { objectId?: string; subtype?: string } };
  return evaluated.result?.subtype === "node" ? (evaluated.result.objectId ?? null) : null;
}

async function elementObjectAt(cdp: CDPSession, x: number, y: number): Promise<string | null> {
  const args = pointArgs(x, y);
  return args ? elementObject(cdp, `${ELEMENT_AT_POINT_EXPRESSION}${args}`) : null;
}

async function releaseObjects(cdp: CDPSession): Promise<void> {
  await cdp
    .send("Runtime.releaseObjectGroup", { objectGroup: OBJECT_GROUP })
    .catch((error: unknown) => noteSuppressedError("browser-pane-pick.release", error, "probe"));
}

function pointArgs(x: number, y: number): string | null {
  return Number.isFinite(x) && Number.isFinite(y) ? `(${Math.round(x)}, ${Math.round(y)})` : null;
}

/** Outline the element under the pointer (nothing over empty space). */
export async function highlightElementAt(scope: PickScope, x: number, y: number): Promise<void> {
  const args = pointArgs(x, y);
  if (!args) return;
  const state = pickState(scope.cdp);
  const mine = (state.epoch += 1);
  const drawn = (await scope.cdp.send("Runtime.evaluate", {
    expression: `${HIGHLIGHT_OR_FRAME_EXPRESSION}${args}`,
    returnByValue: true
  })) as { result?: { value?: unknown } };
  if (drawn.result?.value !== "frame") return keepOnlyLit(scope, scope.cdp);
  const target = await within(HOVER_FRAME_BUDGET_MS, () => resolveInnerTarget(scope, x, y));
  if (mine !== state.epoch) return;
  try {
    if (!target) throw new Error("no element inside the frame");
    await drawOutline(target);
    await keepOnlyLit(scope, target.cdp);
  } catch (error) {
    noteSuppressedError("browser-pane-pick.frame-highlight", error, "best-effort");
    await scope.cdp.send("Runtime.evaluate", {
      expression: `${HIGHLIGHT_EXPRESSION}${args}`,
      returnByValue: true
    });
    await keepOnlyLit(scope, scope.cdp);
  }
}

/** `work`, or null once `ms` pass (the late answer is dropped, `work` itself never draws). */
async function within<T>(ms: number, work: () => Promise<T>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
    timer.unref?.();
  });
  const pending = work().catch((error: unknown) => {
    noteSuppressedError("browser-pane-pick.frame-walk", error, "best-effort");
    return null;
  });
  try {
    return await Promise.race([pending, expired]);
  } finally {
    clearTimeout(timer);
  }
}

async function drawOutline(target: InnerTarget): Promise<void> {
  const { box } = target;
  const hit = JSON.stringify({ el: { localName: target.tag }, ...box });
  await target.cdp.send("Runtime.evaluate", {
    expression: `(${PAGE.drawElementOutline})(${JSON.stringify(HOVER_SLOT)}, ${hit}, true, ${COLORS})`,
    returnByValue: true
  });
}

/** Only `keep` holds an outline from now on. */
async function keepOnlyLit(scope: PickScope, keep: CDPSession): Promise<void> {
  const { lit } = pickState(scope.cdp);
  const others = [...lit].filter((session) => session !== keep);
  lit.clear();
  lit.add(keep);
  await Promise.all(others.map(clearOutline));
}

async function clearOutline(cdp: CDPSession): Promise<void> {
  await cdp
    .send("Runtime.evaluate", { expression: CLEAR_HIGHLIGHT_EXPRESSION, returnByValue: true })
    .catch((error: unknown) => noteSuppressedError("browser-pane-pick.clear", error, "probe"));
}

/** Remove the outline from every document that holds one (a navigated page took its own along already). */
export async function clearPickHighlight(scope: PickScope): Promise<void> {
  const state = pickState(scope.cdp);
  state.epoch += 1;
  const lit = [...state.lit, scope.cdp];
  state.lit.clear();
  await Promise.all([...new Set(lit)].map(clearOutline));
}

async function accessibilityOf(
  cdp: CDPSession,
  objectId: string
): Promise<{ role?: string; name?: string }> {
  try {
    const tree = (await cdp.send("Accessibility.getPartialAXTree", {
      objectId,
      fetchRelatives: false
    })) as { nodes?: unknown[] };
    const node = tree.nodes?.find((candidate) => isRecord(candidate) && !candidate.ignored);
    if (!isRecord(node)) return {};
    const role = isRecord(node.role) && typeof node.role.value === "string" ? node.role.value : "";
    const name = isRecord(node.name) && typeof node.name.value === "string" ? node.name.value : "";
    return {
      ...(role && role !== "generic" && role !== "none" ? { role } : {}),
      ...(name ? { name } : {})
    };
  } catch (error) {
    noteSuppressedError("browser-pane-pick.accessibility", error, "best-effort");
    return {};
  }
}

/** The element at a viewport point (inside an iframe too), described; null on empty space. */
export async function describeElementAt(
  scope: PickScope,
  x: number,
  y: number
): Promise<PickedElement | null> {
  const { cdp } = scope;
  const outer = await describeElementObject(cdp, () => elementObjectAt(cdp, x, y));
  if (!outer || !(isFrameTag(outer.tag) || outer.frameUrl)) return outer;
  try {
    return (await describeInsideFrame(scope, x, y, outer)) ?? outer;
  } catch (error) {
    noteSuppressedError("browser-pane-pick.frame-describe", error, "best-effort");
    return outer;
  }
}

async function nodeObject(cdp: CDPSession, backendNodeId: number): Promise<string | null> {
  const { object } = await cdp.send("DOM.resolveNode", {
    backendNodeId,
    objectGroup: OBJECT_GROUP
  });
  return object.objectId ?? null;
}

/** The iframe elements the target sits in, as selectors outermost first; none when the walk fails. */
async function frameSelectors(target: InnerTarget): Promise<string[]> {
  const selectors: string[] = [];
  try {
    for (const owner of await frameOwnerChain(target)) {
      const step = await describeElementObject(owner.cdp, () =>
        nodeObject(owner.cdp, owner.backendNodeId)
      );
      if (step) selectors.push(pickedElementSelector(step.path));
    }
  } catch (error) {
    noteSuppressedError("browser-pane-pick.frame-selectors", error, "best-effort");
  }
  return selectors;
}

/**
 * The element inside the iframe `outer` described by the frame it lives in;
 * its box is in top-level viewport px and the reference names the frame.
 */
async function describeInsideFrame(
  scope: PickScope,
  x: number,
  y: number,
  outer: PickedElement
): Promise<PickedElement | null> {
  const target = await resolveInnerTarget(scope, x, y);
  if (!target || target.isFrame) return null;
  const inner = await describeElementObject(target.cdp, () =>
    nodeObject(target.cdp, target.backendNodeId)
  );
  if (!inner) return null;
  const { cssVisualViewport: view } = await scope.cdp.send("Page.getLayoutMetrics");
  const box = boxInTop(target.box, target.toTop);
  const selectors = await frameSelectors(target);
  const origin = frameOrigin(inner.frameUrl ?? outer.frameUrl);
  return {
    ...inner,
    rect: {
      x: Math.round(box.left),
      y: Math.round(box.top),
      width: Math.round(box.width),
      height: Math.round(box.height)
    },
    viewport: { width: view.clientWidth, height: view.clientHeight },
    frame: {
      ...(origin ? { origin } : {}),
      ...(selectors.length > 0 ? { selector: selectors.join(" >> ") } : {})
    }
  };
}

function frameOrigin(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const { origin } = new URL(url);
    return origin === "null" ? undefined : origin;
  } catch (error) {
    noteSuppressedError("browser-pane-pick.frame-origin", error, "probe");
    return undefined;
  }
}

async function describeElementObject(
  cdp: CDPSession,
  locate: () => Promise<string | null>
): Promise<PickedElement | null> {
  try {
    const objectId = await locate();
    if (!objectId) return null;
    const described = (await cdp.send("Runtime.callFunctionOn", {
      objectId,
      functionDeclaration: DESCRIBE_ELEMENT_FUNCTION,
      returnByValue: true
    })) as { result?: { value?: unknown }; exceptionDetails?: unknown };
    if (described.exceptionDetails) return null;
    return parsePickedElement(described.result?.value, await accessibilityOf(cdp, objectId));
  } finally {
    await releaseObjects(cdp);
  }
}
