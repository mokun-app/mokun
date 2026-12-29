/**
 * The direct-manipulation edits of a design page (drag to reorder, spacing
 * handles, resize, align) as they travel: the page agent sends one when a
 * gesture ends (`directEdit`), the host passes it on as the `edit` of
 * `editDesignPage`, the runtime validates and applies it
 * (`design-direct-edits.ts`, `design-reorder.ts`). Kept free of imports beyond
 * its sibling vocabulary so the agent's bundle carries nothing else; the
 * decoder is structural — lengths and selectors are judged where they are
 * written.
 */

import { SELECTION_MAX_ELEMENTS } from "./design-edit-properties.js";

export type SpacingSide = "top" | "right" | "bottom" | "left";
export const SPACING_SIDES: readonly SpacingSide[] = ["top", "right", "bottom", "left"];

/** Per-side CSS lengths; an empty string takes the side's edit back. */
export type SpacingSides = Partial<Record<SpacingSide, string>>;

export type AlignAxis = "x" | "y";
export type AlignMode = "start" | "center" | "end" | "distribute";
export const ALIGN_MODES: readonly AlignMode[] = ["start", "center", "end", "distribute"];

/** What the page computes for the selection's parent: the runtime has no layout engine. */
export interface AlignContainer {
  /** Computed `display` (`flex`, `inline-flex`, `grid`, `inline-grid` can be aligned in). */
  display: string;
  /** Computed `flex-direction`; absent for a grid. */
  direction?: string;
}

export type DirectEdit =
  | {
      kind: "reorder";
      selector: string;
      /** A sibling of `selector` (same parent). */
      relativeTo: string;
      position: "before" | "after";
      /** Siblings that move with `selector` as one block, in the order they land after it. */
      with?: string[];
    }
  | {
      kind: "spacing";
      selector: string;
      margin?: SpacingSides;
      padding?: SpacingSides;
      gap?: string;
    }
  | { kind: "resize"; selector: string; width?: string; height?: string }
  | {
      kind: "align";
      /** Elements with one parent, at most `SELECTION_MAX_ELEMENTS`. */
      selectors: string[];
      axis: AlignAxis;
      mode: AlignMode;
      container: AlignContainer;
    };

/** The slide strip's delete and duplicate (`design-slide-edit.ts`); the page agent cannot send it. */
export interface SlideEdit {
  kind: "slides";
  action: "delete" | "duplicate";
  /** The slides' edit selectors (`getDesignDeckNotes`). */
  selectors: string[];
}

/**
 * Longest selector or CSS word a direct edit carries.
 * @provenance cap
 */
const WORD_LIMIT = 512;

/**
 * Most siblings one reorder moves together (a deck's slide selection).
 * @provenance cap
 */
const BLOCK_LIMIT = 256;

type Loose = Record<string, unknown>;

const record = (value: unknown): Loose | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Loose) : null;

const text = (value: unknown, limit = WORD_LIMIT): string | null =>
  typeof value === "string" && value.length <= limit ? value : null;

function words(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > BLOCK_LIMIT) return null;
  const found = value.map((entry) => text(entry));
  return found.every((entry): entry is string => !!entry) ? found : null;
}

function sides(value: unknown): SpacingSides | null {
  const raw = record(value);
  if (!raw) return null;
  const found: SpacingSides = {};
  for (const side of SPACING_SIDES) {
    if (raw[side] === undefined) continue;
    const length = text(raw[side], 24);
    if (length === null) return null;
    found[side] = length;
  }
  return Object.keys(found).length > 0 ? found : null;
}

/** A direct edit, decoded; null when it is none (the shape only — values are judged on apply). */
export function parseDirectEdit(raw: unknown): DirectEdit | null {
  const edit = record(raw);
  const selector = text(edit?.selector);
  if (!edit) return null;
  switch (edit.kind) {
    case "reorder": {
      const relativeTo = text(edit.relativeTo);
      const together = edit.with === undefined ? [] : words(edit.with);
      return selector &&
        relativeTo &&
        together &&
        (edit.position === "before" || edit.position === "after")
        ? {
            kind: "reorder",
            selector,
            relativeTo,
            position: edit.position,
            ...(together.length > 0 ? { with: together } : {})
          }
        : null;
    }
    case "spacing": {
      const margin = edit.margin === undefined ? undefined : sides(edit.margin);
      const padding = edit.padding === undefined ? undefined : sides(edit.padding);
      const gap = edit.gap === undefined ? undefined : text(edit.gap, 24);
      if (!selector || margin === null || padding === null || gap === null) return null;
      if (!margin && !padding && gap === undefined) return null;
      return {
        kind: "spacing",
        selector,
        ...(margin ? { margin } : {}),
        ...(padding ? { padding } : {}),
        ...(gap !== undefined ? { gap } : {})
      };
    }
    case "resize": {
      const width = edit.width === undefined ? undefined : text(edit.width, 24);
      const height = edit.height === undefined ? undefined : text(edit.height, 24);
      if (!selector || width === null || height === null) return null;
      if (width === undefined && height === undefined) return null;
      return {
        kind: "resize",
        selector,
        ...(width !== undefined ? { width } : {}),
        ...(height !== undefined ? { height } : {})
      };
    }
    case "align": {
      const selectors = (Array.isArray(edit.selectors) ? edit.selectors : [])
        .map((entry) => text(entry))
        .filter((entry): entry is string => !!entry);
      const container = record(edit.container);
      const display = text(container?.display, 24);
      const direction =
        container?.direction === undefined ? undefined : text(container.direction, 24);
      const axis = edit.axis;
      const mode = ALIGN_MODES.find((candidate) => candidate === edit.mode);
      if (selectors.length === 0 || selectors.length > SELECTION_MAX_ELEMENTS) return null;
      if (selectors.length !== (edit.selectors as unknown[]).length) return null;
      if ((axis !== "x" && axis !== "y") || !mode || !display || direction === null) return null;
      return {
        kind: "align",
        selectors,
        axis,
        mode,
        container: { display, ...(direction !== undefined ? { direction } : {}) }
      };
    }
    default:
      return null;
  }
}
