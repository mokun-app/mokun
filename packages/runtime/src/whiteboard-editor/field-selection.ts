/** Reading the selection inside an editor field, which lives in a shadow root. */

import { noteSuppressedError } from "../utils/unknown-error.js";

// Typed here: the call's shape differs between engines, and not all of them have it.
type ComposedRanges = (roots: unknown) => StaticRange[];

function composedRangesOf(selection: Selection): ComposedRanges | undefined {
  const call = (selection as { getComposedRanges?: unknown }).getComposedRanges;
  return typeof call === "function" ? (call.bind(selection) as ComposedRanges) : undefined;
}

/** WebKit and Firefox give a range inside a shadow root only to a caller that names the root. */
function composedRange(
  ranges: ComposedRanges,
  root: Node,
  field: HTMLElement
): AbstractRange | undefined {
  // The root is named in an options object, or in older engines as the argument itself.
  for (const roots of [{ shadowRoots: [root] }, root]) {
    try {
      const range = ranges(roots)[0];
      if (range && field.contains(range.startContainer)) return range;
    } catch (error) {
      noteSuppressedError("field-selection.composedRange", error, "probe");
    }
  }
  return undefined;
}

/**
 * The selected range as the field's own tree has it. The document's selection
 * stops at the shadow host, so it never lies inside an editor field.
 */
function rangeAt(field: HTMLElement): AbstractRange | undefined {
  const root = field.getRootNode() as Node & { getSelection?: () => Selection | null };
  const own = root === field.ownerDocument ? undefined : root.getSelection?.();
  const selection = own ?? field.ownerDocument.getSelection();
  if (!selection) return undefined;
  const ranges = !own && root instanceof ShadowRoot ? composedRangesOf(selection) : undefined;
  if (ranges) return composedRange(ranges, root, field);
  return selection.rangeCount > 0 ? selection.getRangeAt(0) : undefined;
}

/** The selection as a live range, when both its ends lie inside `field`; a caret is a collapsed one. */
export function selectedRangeIn(field: HTMLElement): Range | undefined {
  const range = rangeAt(field);
  if (!range || !field.contains(range.startContainer) || !field.contains(range.endContainer))
    return undefined;
  const inside = field.ownerDocument.createRange();
  inside.setStart(range.startContainer, range.startOffset);
  inside.setEnd(range.endContainer, range.endOffset);
  return inside;
}

/** Selects `range`. WebKit ignores `addRange` for a range inside a shadow root. */
export function selectRange(range: Range): void {
  window
    .getSelection()
    ?.setBaseAndExtent(
      range.startContainer,
      range.startOffset,
      range.endContainer,
      range.endOffset
    );
}
