/**
 * Box spacing with distinct inline sides, in logical properties so a
 * right-to-left layout mirrors it: `paddingBox("0", "12px", "10px")` is
 * `padding: 0 10px 0 12px` for left-to-right text.
 */

import type { CSSProperties } from "react";

export function paddingBox(block: string, start: string, end: string): CSSProperties {
  return { paddingBlock: block, paddingInline: `${start} ${end}` };
}

export function marginBox(block: string, start: string, end: string): CSSProperties {
  return { marginBlock: block, marginInline: `${start} ${end}` };
}
