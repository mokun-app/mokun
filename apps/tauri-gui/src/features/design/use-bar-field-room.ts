/**
 * Which width the design bar resolves at so its page field stays readable (`widthForField`):
 * after every draw the bar's and the field's widths are read from the DOM, so the layout just
 * drawn is learned before the next choice and a layout switch never learns the old field.
 */

import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import {
  layoutKey,
  resolveBar,
  widthForField,
  type BarEntryId,
  type UiBarId
} from "../../ui/actions/ui-bars.js";

/**
 * Narrowest page field before the bar folds further: about 18 Latin characters at caption
 * size beside the stack glyph and chevron. @provenance design
 */
export const PAGE_FIELD_MIN_WIDTH = 160;

export function useBarFieldRoom(
  id: UiBarId,
  barRef: RefObject<HTMLElement | null>,
  fieldRef: RefObject<HTMLElement | null>,
  width: number | null,
  present: readonly BarEntryId[]
): number | null {
  const besides = useRef(new Map<string, number>());
  const [, relearn] = useState(0);
  const chosen =
    width === null
      ? null
      : widthForField(id, width, present, besides.current, PAGE_FIELD_MIN_WIDTH);
  const key = chosen === null ? null : layoutKey(resolveBar(id, chosen, present));
  useLayoutEffect(() => {
    const bar = barRef.current;
    const field = fieldRef.current;
    if (key === null || !bar || !field) return;
    const fieldWidth = field.getBoundingClientRect().width;
    // A field drawn 0 wide has no layout (hidden, or no layout engine): nothing to learn.
    if (fieldWidth <= 0) return;
    const beside = Math.round(bar.clientWidth - fieldWidth);
    if (besides.current.get(key) === beside) return;
    besides.current.set(key, beside);
    relearn((count) => count + 1);
  });
  return chosen;
}
