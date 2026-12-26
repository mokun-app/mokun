/**
 * `.padding(…)` and `.frame(…)` as CSS: written after a background or border
 * they sit outside it, as in SwiftUI, so they wrap the element.
 */

import type { Arg, Expr } from "./swift-expr.js";
import { byLabel, word } from "./view-args.js";
import { wrap, type El } from "./view-dom.js";
import { lengthCss, note, type Env } from "./view-context.js";

const SIDES = {
  top: "padding-block-start",
  bottom: "padding-block-end",
  leading: "padding-inline-start",
  trailing: "padding-inline-end"
} as const;
type Side = keyof typeof SIDES;
const ALL_SIDES: Side[] = ["top", "bottom", "leading", "trailing"];

const EDGE_NAMES = new Set([
  "horizontal",
  "vertical",
  "top",
  "bottom",
  "leading",
  "trailing",
  "all"
]);

/** `.horizontal`, `[.top, .bottom]`: an edge set rather than an amount. */
const isEdgeSet = (expr: Expr): boolean =>
  expr.k === "array" || (expr.k === "path" && expr.implicit && EDGE_NAMES.has(word(expr) ?? ""));

/** The sides an edge set names (`.horizontal`, `[.top, .bottom]`, none = all). */
function sidesOf(edges: Expr | undefined): Side[] {
  const names = edges?.k === "array" ? edges.items.map(word) : [word(edges)];
  const sides = new Set<Side>();
  for (const name of names) {
    if (name === "horizontal") sides.add("leading").add("trailing");
    else if (name === "vertical") sides.add("top").add("bottom");
    else if (name === "top" || name === "bottom" || name === "leading" || name === "trailing") {
      sides.add(name);
    } else if (name === "all" || name === undefined) ALL_SIDES.forEach((side) => sides.add(side));
  }
  return [...sides];
}

/** The padding each side gets from the arguments of `.padding(…)`; empty when no amount is stated. */
function paddingSides(args: readonly Arg[], env: Env): Map<Side, string> {
  const values = new Map<Side, string>();
  const [first, second] = args.map((arg) => arg.value);
  if (first?.k === "call" && word(first.fn) === "EdgeInsets") {
    for (const side of ALL_SIDES) {
      const value = byLabel(first.args, side);
      const css = value ? lengthCss(value, env, "spacing") : null;
      if (css) values.set(side, css);
    }
    return values;
  }
  const edged = first !== undefined && isEdgeSet(first);
  const amount = edged ? second : first;
  const css = amount ? lengthCss(amount, env, "spacing") : null;
  if (css) for (const side of sidesOf(edged ? first : undefined)) values.set(side, css);
  return values;
}

export function padding(els: El[], args: readonly Arg[], env: Env): El[] {
  const values = paddingSides(args, env);
  if (values.size === 0) {
    note(env, "padding without a value (the platform's default) is not reproduced");
    return els;
  }
  return els.map((node) => {
    const overlaps = [...values.keys()].some((side) => node.style.has(SIDES[side]));
    const target = node.painted || overlaps ? wrap(node, {}) : node;
    for (const [side, css] of values) target.style.set(SIDES[side], css);
    target.style.set("box-sizing", "border-box");
    return target;
  });
}

export function frame(els: El[], args: readonly Arg[], env: Env): El[] {
  const sizes: Array<[string, string]> = [
    ["width", "width"],
    ["height", "height"],
    ["minWidth", "min-width"],
    ["minHeight", "min-height"],
    ["maxWidth", "max-width"],
    ["maxHeight", "max-height"]
  ];
  const style = new Map<string, string>();
  for (const [label, property] of sizes) {
    const value = byLabel(args, label);
    if (!value) continue;
    const flexible = word(value) === "infinity";
    const css = flexible ? "100%" : lengthCss(value, env, "size");
    if (css)
      style.set(
        flexible && property.startsWith("max") ? property.replace("max-", "") : property,
        css
      );
  }
  if (style.size === 0) return els;
  return els.map((node) => {
    const target = node.painted ? wrap(node, {}) : node;
    for (const [property, css] of style) target.style.set(property, css);
    target.style.set("box-sizing", "border-box");
    if (style.has("width") && !node.painted) target.style.set("flex-shrink", "0");
    return target;
  });
}
