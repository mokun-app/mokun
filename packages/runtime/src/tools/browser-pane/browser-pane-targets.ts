/**
 * Element targeting for agent actions: snapshot ref → selector → role(+name) →
 * text → viewport coordinates. Validation and labels are pure; resolution takes
 * the live Playwright page and looks in every frame of it.
 */

import type { Frame, Locator, Page } from "playwright";
import { phrase } from "../../agent/presentation/display-catalog/render-phrase.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import { toApprovalLine } from "../tool-call-purpose.js";
import { paneDeadlineMs } from "./browser-pane-deadline.js";
import type { BrowserPaneTarget } from "./browser-pane-types.js";

export type BrowserPaneTargetKind = "ref" | "selector" | "role" | "text" | "point";

/**
 * Re-check interval while a target has not rendered yet.
 * @provenance design
 */
const TARGET_POLL_MS = 150;

/** A snapshot ref: `e12`, or `f1e7` for an element inside a frame. */
const REF_PATTERN = /^\[?(?:ref=)?((?:f\d+)?e\d+)\]?$/i;

/** The ref in any spelling a model copies it in (`e12`, `ref=e12`, `[ref=e12]`); undefined otherwise. */
export function normalizeBrowserPaneRef(value: string | undefined): string | undefined {
  return value ? REF_PATTERN.exec(value.trim())?.[1]?.toLowerCase() : undefined;
}

export type ValidatedTarget =
  | { ok: true; kind: BrowserPaneTargetKind; target: BrowserPaneTarget }
  | { ok: false; error: string };

const NO_TARGET_ERROR = "No target given: pass ref, role+name, text, selector, or x+y.";

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function finiteNumber(value: number | undefined): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/** Normalize a target and decide which resolution path it takes. */
export function validateBrowserPaneTarget(
  input: BrowserPaneTarget | undefined,
  viewport?: { width: number; height: number }
): ValidatedTarget {
  if (!input) return { ok: false, error: NO_TARGET_ERROR };
  const ref = normalizeBrowserPaneRef(input.ref);
  const selector = nonEmpty(input.selector);
  const role = nonEmpty(input.role)?.toLowerCase();
  const name = nonEmpty(input.name);
  const text = nonEmpty(input.text);
  const x = finiteNumber(input.x);
  const y = finiteNumber(input.y);
  const nthRaw = finiteNumber(input.nth);
  const nth = nthRaw !== undefined && nthRaw >= 0 ? Math.floor(nthRaw) : undefined;
  const base: BrowserPaneTarget = nth !== undefined ? { nth } : {};

  // A ref names one element; the other locators beside it only say what it is
  // and take over when the ref is stale.
  if (ref) {
    const rest = {
      ...(selector ? { selector } : {}),
      ...(role ? { role } : {}),
      ...(name ? { name } : {}),
      ...(text ? { text } : {}),
      ...(nth !== undefined ? { nth } : {})
    };
    return { ok: true, kind: "ref", target: { ref, ...rest } };
  }
  if (selector) return { ok: true, kind: "selector", target: { ...base, selector } };
  if (role) {
    return { ok: true, kind: "role", target: { ...base, role, ...(name ? { name } : {}) } };
  }
  // A name without a role is still visible text the model saw in the snapshot.
  const visibleText = text ?? name;
  if (visibleText) return { ok: true, kind: "text", target: { ...base, text: visibleText } };
  if (x !== undefined && y !== undefined) {
    if (x < 0 || y < 0) return { ok: false, error: "Coordinates must be non-negative." };
    if (viewport && (x > viewport.width || y > viewport.height)) {
      return {
        ok: false,
        error: `Point (${x}, ${y}) is outside the ${viewport.width}x${viewport.height} viewport.`
      };
    }
    return { ok: true, kind: "point", target: { x, y } };
  }
  if (x !== undefined || y !== undefined) {
    return { ok: false, error: "Coordinates need both x and y." };
  }
  return { ok: false, error: NO_TARGET_ERROR };
}

function quoteLabel(value: string): string {
  return `“${toApprovalLine(value, 58)}”`;
}

/** Human label for a target ("“Sign in”", "the textbox", "(120, 40)"). */
export function describeBrowserPaneTarget(target: BrowserPaneTarget): string {
  if (target.name) return quoteLabel(target.name);
  if (target.text) return quoteLabel(target.text);
  if (target.role) return `the ${target.role}`;
  if (target.selector) return quoteLabel(target.selector);
  if (target.ref) return `ref ${target.ref}`;
  if (target.x !== undefined && target.y !== undefined) {
    return `(${Math.round(target.x)}, ${Math.round(target.y)})`;
  }
  return "the page";
}

/**
 * The full target of a validated call for the approval dialog: which path
 * resolves it (a selector wins over role+name, which wins over text) and which
 * match, so the user reads what will actually be hit.
 */
export function validatedTargetApprovalPhrase(
  validated: Extract<ValidatedTarget, { ok: true }>
): DisplayPhrase {
  const { target } = validated;
  if (validated.kind === "point") {
    return phrase("ask.target.point", {
      x: Math.round(target.x ?? 0),
      y: Math.round(target.y ?? 0)
    });
  }
  const role = target.role ?? "";
  if (validated.kind === "ref") {
    if (!target.name) return phrase("ask.target.element", { selector: target.ref ?? "" });
    const name = toApprovalLine(target.name, 58);
    return role
      ? phrase("ask.target.role_named", { role, name })
      : phrase("ask.target.text", { text: name });
  }
  const base =
    validated.kind === "selector"
      ? phrase("ask.target.element", { selector: toApprovalLine(target.selector ?? "", 58) })
      : validated.kind === "text"
        ? phrase("ask.target.text", { text: toApprovalLine(target.text ?? "", 58) })
        : target.name
          ? phrase("ask.target.role_named", { role, name: toApprovalLine(target.name, 58) })
          : phrase("ask.target.role", { role });
  return target.nth !== undefined
    ? phrase("ask.target.nth", { target: base, n: target.nth + 1 })
    : base;
}

export type ResolvedTarget =
  | { kind: "locator"; locator: Locator; detail?: string }
  | { kind: "point"; x: number; y: number }
  | { kind: "missing"; error: string };

type AriaRole = Parameters<Page["getByRole"]>[0];
type Scope = Page | Frame;

/** One way to find the target in a frame; later strategies run only when earlier ones find nothing. */
interface Strategy {
  via: string;
  locate: (scope: Scope) => Locator;
}

function strategiesFor(kind: BrowserPaneTargetKind, target: BrowserPaneTarget): Strategy[] {
  if (kind === "selector")
    return [{ via: "selector", locate: (s) => s.locator(target.selector ?? "") }];
  if (kind === "role") {
    const byRole: Strategy = {
      via: "role",
      locate: (s) =>
        s.getByRole(
          target.role as AriaRole,
          target.name ? { name: target.name, exact: false } : undefined
        )
    };
    // The model's role guess may be wrong while its name is what the page shows.
    return target.name
      ? [byRole, { via: "text", locate: (s) => s.getByText(target.name ?? "", { exact: false }) }]
      : [byRole];
  }
  const text = target.text ?? "";
  return [
    { via: "text", locate: (s) => s.getByText(text, { exact: false }) },
    { via: "label", locate: (s) => s.getByLabel(text, { exact: false }) },
    { via: "placeholder", locate: (s) => s.getByPlaceholder(text, { exact: false }) },
    { via: "title", locate: (s) => s.getByTitle(text, { exact: false }) },
    { via: "alt text", locate: (s) => s.getByAltText(text, { exact: false }) }
  ];
}

interface MatchGroup {
  locator: Locator;
  count: number;
  visible: boolean;
}

/** The matches of one locator, narrowed to the visible ones when there are any. */
async function matchesIn(locator: Locator): Promise<MatchGroup> {
  const total = await locator.count();
  if (total === 0) return { locator, count: 0, visible: false };
  const visible = locator.filter({ visible: true });
  const visibleCount = await visible.count();
  return visibleCount > 0
    ? { locator: visible, count: visibleCount, visible: true }
    : { locator, count: total, visible: false };
}

/**
 * Matches of a strategy in every frame (the page's own first). A frame that
 * went away mid-search has no matches; an invalid selector in the main frame
 * is the caller's error to report. Visible matches shadow hidden twins.
 */
async function searchFrames(page: Page, strategy: Strategy): Promise<MatchGroup[]> {
  const mainFrame = page.mainFrame();
  const groups = await Promise.all(
    page.frames().map(async (frame) => {
      try {
        return await matchesIn(strategy.locate(frame));
      } catch (error) {
        if (frame === mainFrame) throw error;
        noteSuppressedError("browser-pane-targets.frame-search", error, "probe");
        return { locator: strategy.locate(frame), count: 0, visible: false };
      }
    })
  );
  const found = groups.filter((group) => group.count > 0);
  return found.some((group) => group.visible) ? found.filter((group) => group.visible) : found;
}

interface Found {
  groups: MatchGroup[];
  via: string;
  primary: string;
}

async function findTarget(
  page: Page,
  kind: BrowserPaneTargetKind,
  target: BrowserPaneTarget
): Promise<Found> {
  const strategies = strategiesFor(kind, target);
  for (const strategy of strategies) {
    const groups = await searchFrames(page, strategy);
    if (groups.length > 0) return { groups, via: strategy.via, primary: strategies[0]!.via };
  }
  return { groups: [], via: strategies[0]!.via, primary: strategies[0]!.via };
}

/** Search once (its error is the caller's), then keep searching until the target renders or the patience runs out. */
async function findWithPatience(
  page: Page,
  kind: BrowserPaneTargetKind,
  target: BrowserPaneTarget
): Promise<Found> {
  const deadline = Date.now() + Math.round(paneDeadlineMs("action") / 2);
  let found = await findTarget(page, kind, target);
  while (found.groups.length === 0 && Date.now() < deadline) {
    await page.waitForTimeout(TARGET_POLL_MS).catch((error: unknown) => {
      noteSuppressedError("browser-pane-targets.poll", error, "probe");
    });
    try {
      found = await findTarget(page, kind, target);
    } catch (error) {
      // A page replacing its document mid-search fails one poll, not the target.
      noteSuppressedError("browser-pane-targets.retry", error, "probe");
    }
  }
  return found;
}

function totalOf(groups: readonly MatchGroup[]): number {
  return groups.reduce((sum, group) => sum + group.count, 0);
}

/** The `index`-th match across the frames' groups. */
function nthMatch(groups: readonly MatchGroup[], index: number): Locator | undefined {
  let rest = index;
  for (const group of groups) {
    if (rest < group.count) return group.locator.nth(rest);
    rest -= group.count;
  }
  return undefined;
}

async function resolveRef(page: Page, ref: string): Promise<ResolvedTarget> {
  const stale: ResolvedTarget = {
    kind: "missing",
    error: `Ref ${ref} is not on the page (refs come from the latest snapshot of this tab). Call snapshot again.`
  };
  const locator = page.locator(`aria-ref=${ref}`);
  try {
    return (await locator.count()) > 0 ? { kind: "locator", locator } : stale;
  } catch (error) {
    noteSuppressedError("browser-pane-targets.ref", error, "probe");
    return stale;
  }
}

/** A stale ref falls back to the locator the same target carries; the detail tells the model. */
async function resolveRefOrFallback(
  page: Page,
  target: BrowserPaneTarget
): Promise<ResolvedTarget> {
  const ref = target.ref ?? "";
  const resolved = await resolveRef(page, ref);
  if (resolved.kind !== "missing") return resolved;
  const { ref: _stale, ...others } = target;
  const fallback = validateBrowserPaneTarget(others);
  if (!fallback.ok) return resolved;
  const next = await resolveBrowserPaneTarget(page, fallback);
  if (next.kind !== "locator") return next;
  const note = `ref ${ref} was stale (refs come from the latest snapshot); matched by ${fallback.kind} instead.`;
  return { ...next, detail: next.detail ? `${note} ${next.detail}` : note };
}

/**
 * Resolve a validated target to one locator (or a point). A target that has not
 * rendered yet is waited for, half the action deadline at most.
 */
export async function resolveBrowserPaneTarget(
  page: Page,
  validated: Extract<ValidatedTarget, { ok: true }>
): Promise<ResolvedTarget> {
  const { kind, target } = validated;
  if (kind === "point") return { kind: "point", x: target.x ?? 0, y: target.y ?? 0 };
  if (kind === "ref") return resolveRefOrFallback(page, target);
  let found: Found;
  try {
    found = await findWithPatience(page, kind, target);
  } catch (error) {
    return {
      kind: "missing",
      error: `Invalid target: ${unknownErrorMessage(error).split("\n")[0]}`
    };
  }
  const label = describeBrowserPaneTarget(target);
  const count = totalOf(found.groups);
  if (count === 0) {
    return {
      kind: "missing",
      error: `No element matches ${label}. Call snapshot to see the current page.`
    };
  }
  const via = found.via === found.primary ? "" : ` (matched by ${found.via})`;
  if (target.nth !== undefined) {
    const locator = nthMatch(found.groups, target.nth);
    if (!locator) {
      return {
        kind: "missing",
        error: `Only ${count} element(s) match ${label}; nth=${target.nth} is out of range.`
      };
    }
    return { kind: "locator", locator, ...(via ? { detail: via.trim() } : {}) };
  }
  const first = nthMatch(found.groups, 0)!;
  if (count > 1) {
    return {
      kind: "locator",
      locator: first,
      detail: `${count} elements match ${label}${via}; used the first (pass nth to pick another).`
    };
  }
  return { kind: "locator", locator: first, ...(via ? { detail: via.trim() } : {}) };
}
