/**
 * The vocabulary of a design edit shared with the design preview agent that
 * runs inside the page: the style block's id, the properties Edit mode offers
 * and the draft pace. Kept free of imports so the agent's bundle carries
 * nothing else; the agent's `protocol.ts` re-exports what its hosts read.
 */

/**
 * A page being written is rebuilt by the runtime at most this often, and a host
 * reloads its draft view at most this often: repairing and rendering a large
 * page costs more than a viewer can use. Pinned to both hosts by
 * `contracts/design-preview-agent.json` (`draftMinIntervalMs`).
 * @provenance design
 */
export const DESIGN_DRAFT_MIN_INTERVAL_MS = 700;

/**
 * Elements one selection holds: the agent stops adding picks here and one
 * element reference lists this many (the rest are counted, not shown).
 * @provenance cap
 */
export const SELECTION_MAX_ELEMENTS = 12;

/**
 * Computed style a picked element's facts carry (`computedStyles`): what a
 * design edit changes or has to match, read as `getComputedStyle` returns it.
 */
export const PICKED_STYLE_PROPERTIES = [
  "color",
  "background-color",
  "font-family",
  "font-size",
  "font-weight",
  "line-height",
  "padding",
  "margin",
  "gap",
  "border-radius",
  "border",
  "box-shadow",
  "display",
  "width",
  "height"
] as const;

/**
 * Elements one change to all alike may reach, the picked one included; a page with more refuses the
 * wider scope. Also how many the page agent outlines.
 * @provenance cap
 */
export const DESIGN_ALIKE_MAX_ELEMENTS = 200;

export const DESIGN_EDITS_STYLE_ID = "mokun-design-edits";

/** Properties Edit mode offers; anything else is refused (custom properties are tokens). */
export const EDITABLE_STYLE_PROPERTIES = [
  "color",
  "background-color",
  "font-size",
  "font-weight",
  "line-height",
  "letter-spacing",
  "text-align",
  "padding",
  "margin",
  "border-radius",
  "gap",
  "display",
  "object-fit"
] as const;

/** Attributes Edit mode writes onto the picked element; anything else is refused. */
export const EDITABLE_ATTRIBUTES = ["alt"] as const;

/** The folder beside a page that holds the images the user replaced (`design-image-edit.ts`). */
export const DESIGN_IMAGE_FOLDER = "images";

/** Id of the `<script type="application/json">` block in which a page declares its own tweak controls. */
export const DESIGN_TWEAKS_SCRIPT_ID = "mokun-tweaks";

/**
 * An attribute a tweak sets on `<html>` for the page's CSS to react to
 * (`[data-hero="split"] …`); the agent previews only names of this shape.
 */
export const DESIGN_TWEAK_ATTRIBUTE_PATTERN = /^data-(?!mokun)[a-z0-9-]{1,40}$/;

/**
 * The phrasing elements a line of text may carry inside it and still be typed
 * into as a whole: the page agent edits the element's own text nodes in place,
 * the write path replaces those nodes, and neither touches these children.
 */
export const TEXT_RUN_INLINE_TAGS: ReadonlySet<string> = new Set([
  "b",
  "strong",
  "i",
  "em",
  "u",
  "s",
  "small",
  "mark",
  "span",
  "a",
  "code",
  "sup",
  "sub",
  "br"
]);
