import type { Arg, Closure, Expr } from "./swift-expr.js";
import { splitCallee } from "./tokens.js";
import { wrap, type El } from "./view-dom.js";
import { colorCss, lengthCss, note, numberOf, type Env } from "./view-context.js";

/**
 * SwiftUI modifiers as the CSS they stand for, applied in source order to the
 * element a view became. A value comes from the code (a token reference, a
 * literal, a prop's sample); one that is not stated there — a text style, a
 * platform default — is left out and told in the component's notes. Padding
 * and frames written after a background or border sit outside it, as in
 * SwiftUI, so they wrap the element instead of joining its style.
 */

/** Modifiers that carry behavior or accessibility, not looks. */
const NON_VISUAL = new Set([
  "disabled",
  "id",
  "tag",
  "help",
  "animation",
  "transition",
  "contentShape",
  "allowsHitTesting",
  "focusable",
  "environment",
  "environmentObject",
  "task",
  "buttonStyle",
  "toggleStyle",
  "labelStyle",
  "textFieldStyle",
  "listStyle",
  "controlSize",
  "keyboardShortcut",
  "lineSpacing",
  "fixedSize",
  "layoutPriority",
  "zIndex",
  "scrollContentBackground"
]);

const BEHAVIOR_PREFIX = /^(?:on[A-Z]|accessibility)/;

const FONT_WEIGHTS: Readonly<Record<string, string>> = {
  ultraLight: "100",
  thin: "200",
  light: "300",
  regular: "400",
  medium: "500",
  semibold: "600",
  bold: "700",
  heavy: "800",
  black: "900"
};

const FONT_DESIGNS: Readonly<Record<string, string>> = {
  monospaced: "ui-monospace, SFMono-Regular, Menlo, monospace",
  serif: "ui-serif, Georgia, serif",
  rounded: "ui-rounded, system-ui, sans-serif",
  default: "system-ui, -apple-system, sans-serif"
};

const SIDES = {
  top: "padding-block-start",
  bottom: "padding-block-end",
  leading: "padding-inline-start",
  trailing: "padding-inline-end"
} as const;
type Side = keyof typeof SIDES;
const ALL_SIDES: Side[] = ["top", "bottom", "leading", "trailing"];

const word = (expr: Expr | undefined): string | undefined =>
  expr?.k === "path" ? expr.parts[expr.parts.length - 1] : undefined;

const byLabel = (args: readonly Arg[], label: string): Expr | undefined =>
  args.find((arg) => arg.label === label)?.value;

const positional = (args: readonly Arg[]): Expr[] =>
  args.filter((arg) => !arg.label).map((arg) => arg.value);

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

function padding(els: El[], args: readonly Arg[], env: Env): El[] {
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

function frame(els: El[], args: readonly Arg[], env: Env): El[] {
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

/** The corner radius a shape expression states (`RoundedRectangle(cornerRadius:)`, `Circle()`, `Capsule()`). */
function shapeRadius(shape: Expr, env: Env): string | null {
  if (shape.k !== "call") return null;
  const name = word(shape.fn);
  if (name === "Circle" || name === "Ellipse") return "50%";
  if (name === "Capsule") return "9999px";
  if (name === "Rectangle") return "0";
  const radius = byLabel(shape.args, "cornerRadius") ?? positional(shape.args)[0];
  return name === "RoundedRectangle" && radius ? lengthCss(radius, env, "corner radius") : null;
}

/** A shape with `.fill(color)` or `.stroke(color, lineWidth:)` on it: its radius and the paint. */
function shapePaint(
  expr: Expr,
  env: Env
): { radius: string | null; fill?: string; stroke?: { color: string; width: string } } | null {
  if (expr.k === "call") {
    const callee = splitCallee(expr.fn);
    if (
      callee?.base &&
      (callee.name === "fill" || callee.name === "stroke" || callee.name === "strokeBorder")
    ) {
      const radius = shapeRadius(callee.base, env);
      const color = expr.args[0]
        ? colorCss(expr.args[0].value, env, callee.name === "fill" ? "background" : "border")
        : null;
      if (!color) return null;
      if (callee.name === "fill") return { radius, fill: color };
      const widthExpr = byLabel(expr.args, "lineWidth");
      const width = (widthExpr ? lengthCss(widthExpr, env, "border") : null) ?? "1px";
      return { radius, stroke: { color, width } };
    }
    const radius = shapeRadius(expr, env);
    if (radius) return { radius };
  }
  return null;
}

function paint(els: El[], style: Record<string, string>): El[] {
  for (const node of els) {
    for (const [property, value] of Object.entries(style)) {
      if (property === "box-shadow" && node.style.has("box-shadow")) {
        node.style.set(property, `${node.style.get("box-shadow")}, ${value}`);
      } else node.style.set(property, value);
    }
    node.painted = true;
  }
  return els;
}

function background(els: El[], args: readonly Arg[], env: Env): El[] {
  const value = positional(args)[0] ?? byLabel(args, "content");
  if (!value) return els;
  const color = colorCss(value, env, "background");
  if (color) return paint(els, { background: color });
  const shape = shapePaint(value, env);
  if (shape?.fill) {
    return paint(els, {
      background: shape.fill,
      ...(shape.radius ? { "border-radius": shape.radius } : {})
    });
  }
  note(env, "a background that is not a color or a filled shape is not reproduced");
  return els;
}

function overlay(els: El[], args: readonly Arg[], env: Env): El[] {
  const value = positional(args)[0] ?? byLabel(args, "content");
  const shape = value ? shapePaint(value, env) : null;
  if (!shape?.stroke) {
    note(env, "an overlay that is not a stroked shape is not reproduced");
    return els;
  }
  return paint(els, {
    "box-shadow": `inset 0 0 0 ${shape.stroke.width} ${shape.stroke.color}`,
    ...(shape.radius ? { "border-radius": shape.radius } : {})
  });
}

function font(els: El[], args: readonly Arg[], env: Env): El[] {
  const value = positional(args)[0];
  if (value?.k !== "call") {
    note(env, "a text style (.body, .title …) has no fixed size and is not reproduced");
    return els;
  }
  const callee = splitCallee(value.fn);
  const style: Record<string, string> = {};
  const size = byLabel(value.args, "size");
  const css = size ? lengthCss(size, env, "type") : null;
  if (css) style["font-size"] = css;
  const weight = word(byLabel(value.args, "weight"));
  if (weight && FONT_WEIGHTS[weight]) style["font-weight"] = FONT_WEIGHTS[weight];
  const design = word(byLabel(value.args, "design"));
  if (design && FONT_DESIGNS[design]) style["font-family"] = FONT_DESIGNS[design];
  const custom = callee?.name === "custom" ? positional(value.args)[0] : undefined;
  if (custom?.k === "str" && typeof custom.parts[0] === "string") {
    style["font-family"] = `"${custom.parts[0].replace(/"/g, "")}", system-ui, sans-serif`;
  }
  if (Object.keys(style).length === 0) note(env, "a font that states no size is not reproduced");
  for (const node of els)
    for (const [property, v] of Object.entries(style)) node.style.set(property, v);
  return els;
}

function shadow(els: El[], args: readonly Arg[], env: Env): El[] {
  const num = (label: string): number => {
    const value = byLabel(args, label);
    return value ? (numberOf(value, env) ?? 0) : 0;
  };
  const colorExpr = byLabel(args, "color");
  const color = (colorExpr ? colorCss(colorExpr, env, "shadow") : null) ?? "rgba(0, 0, 0, 0.33)";
  const radius =
    num("radius") || (positional(args)[0] ? (numberOf(positional(args)[0]!, env) ?? 0) : 0);
  return paint(els, { "box-shadow": `${num("x")}px ${num("y")}px ${radius}px ${color}` });
}

function setStyle(els: El[], property: string, value: string | null): El[] {
  if (value !== null) for (const node of els) node.style.set(property, value);
  return els;
}

const TEXT_ALIGN: Readonly<Record<string, string>> = {
  leading: "start",
  center: "center",
  trailing: "end"
};

/** `els` with the modifier `name(args) { closures }` applied. */
export function applyModifier(
  els: El[],
  name: string,
  args: readonly Arg[],
  closures: readonly Closure[],
  env: Env
): El[] {
  const first = positional(args)[0];
  switch (name) {
    case "padding":
      return padding(els, args, env);
    case "frame":
      return frame(els, args, env);
    case "background":
      return background(els, args, env);
    case "overlay":
      return overlay(els, args, env);
    case "foregroundStyle":
    case "foregroundColor":
      return setStyle(els, "color", first ? colorCss(first, env, "text color") : null);
    case "font":
      return font(els, args, env);
    case "fontWeight": {
      const weight = word(first);
      return setStyle(els, "font-weight", (weight && FONT_WEIGHTS[weight]) || null);
    }
    case "bold":
      return setStyle(els, "font-weight", "700");
    case "italic":
      return setStyle(els, "font-style", "italic");
    case "monospaced":
      return setStyle(els, "font-family", FONT_DESIGNS.monospaced!);
    case "multilineTextAlignment":
      return setStyle(els, "text-align", TEXT_ALIGN[word(first) ?? ""] ?? null);
    case "lineLimit": {
      const lines = first ? numberOf(first, env) : null;
      if (lines === 1) {
        for (const node of els) {
          node.style.set("white-space", "nowrap");
          node.style.set("overflow", "hidden");
          node.style.set("text-overflow", "ellipsis");
        }
      } else if (lines !== null && lines > 1) {
        setStyle(els, "display", "-webkit-box");
        setStyle(els, "-webkit-line-clamp", String(lines));
        setStyle(els, "-webkit-box-orient", "vertical");
        setStyle(els, "overflow", "hidden");
      }
      return els;
    }
    case "opacity": {
      const amount = first ? numberOf(first, env) : null;
      return setStyle(els, "opacity", amount === null ? null : String(amount));
    }
    case "cornerRadius":
      paint(els, {});
      setStyle(els, "overflow", "hidden");
      return setStyle(els, "border-radius", first ? lengthCss(first, env, "corner radius") : null);
    case "clipShape": {
      const radius = first ? shapeRadius(first, env) : null;
      paint(els, {});
      setStyle(els, "overflow", "hidden");
      return setStyle(els, "border-radius", radius);
    }
    case "border": {
      const color = first ? colorCss(first, env, "border") : null;
      const widthExpr = byLabel(args, "width");
      const width = (widthExpr ? lengthCss(widthExpr, env, "border") : null) ?? "1px";
      return color ? paint(els, { "box-shadow": `inset 0 0 0 ${width} ${color}` }) : els;
    }
    case "shadow":
      return shadow(els, args, env);
    case "offset": {
      const x = byLabel(args, "x");
      const y = byLabel(args, "y");
      const px = (value: Expr | undefined): string =>
        value ? (lengthCss(value, env, "spacing") ?? "0px") : "0px";
      return setStyle(els, "transform", `translate(${px(x)}, ${px(y)})`);
    }
    case "fill": {
      const color = first ? colorCss(first, env, "background") : null;
      return setStyle(els, "background", color);
    }
    case "stroke":
    case "strokeBorder": {
      const color = first ? colorCss(first, env, "border") : null;
      const widthExpr = byLabel(args, "lineWidth");
      const width = (widthExpr ? lengthCss(widthExpr, env, "border") : null) ?? "1px";
      if (!color) return els;
      paint(els, { "box-shadow": `inset 0 0 0 ${width} ${color}`, background: "transparent" });
      return els;
    }
    default:
      void closures;
      if (!NON_VISUAL.has(name) && !BEHAVIOR_PREFIX.test(name)) {
        note(env, `.${name} is not reproduced`);
      }
      return els;
  }
}
