import type { BodyProps } from "./text-chain.js";
import { pxText } from "./units.js";

/**
 * The box a text body sits in: a column that anchors its paragraphs to the
 * top, middle or bottom, inside the shape's insets.
 */

export interface Inset {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Declarations of a text container; `shape` is the extra inset the geometry's text rectangle adds, `border` the outline the CSS box already spends. */
export function bodyDeclarations(body: BodyProps, k: number, shape: Inset, border = 0): string[] {
  const side = (inset: number, extra: number) => pxText(Math.max(0, inset * k + extra - border));
  const { insets } = body;
  const out = [
    "display:flex",
    "flex-direction:column",
    `justify-content:${body.anchor === "ctr" ? "center" : body.anchor === "b" ? "flex-end" : "flex-start"}`,
    `padding:${side(insets.top, shape.top)} ${side(insets.right, shape.right)} ${side(insets.bottom, shape.bottom)} ${side(insets.left, shape.left)}`,
    `white-space:${body.wrap ? "pre-wrap" : "pre"}`
  ];
  if (body.anchorCenter) out.push("align-items:center");
  if (body.vertical) {
    out.push(`writing-mode:${body.vertical === "vert" ? "vertical-rl" : "vertical-lr"}`);
    if (body.vertical === "vert270") out.push("transform:rotate(180deg)");
  }
  return out;
}

export const NO_INSET: Inset = { left: 0, top: 0, right: 0, bottom: 0 };
