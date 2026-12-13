import type { Expr } from "./swift-expr.js";
import type { StaticMember } from "./swift-read.js";

/**
 * The design tokens a Swift codebase declares as static members of types and
 * extensions, with the values exactly as the code computes them: a color from
 * its components (`Color(red:green:blue:)`, `NSColor(srgbRed:…)`, a hex
 * literal, `white:`), a light/dark pair from a call or tuple that labels two
 * colors `light` and `dark`, `.opacity(_)` on a color, a number from a literal
 * or arithmetic, and any of those through a reference to another member
 * (`Theme.accent`, `pair.light`). A member the reader cannot evaluate is not a
 * token — nothing is guessed.
 */

export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

export type Val =
  | { t: "num"; v: number }
  | { t: "color"; c: Rgba }
  | { t: "pair"; light: Val; dark: Val }
  | { t: "tuple"; items: ReadonlyMap<string, Val> };

export type SourceMember = StaticMember & { file: string };

export type TokenKind = "color" | "length" | "number";

export interface NativeToken {
  /** Dotted owner path (`Theme.Space`). */
  owner: string;
  name: string;
  /** Path of the Swift file that declares it, relative to the codebase. */
  file: string;
  kind: TokenKind;
  /** The value in CSS (light theme for a pair). */
  value: string;
  /** The dark theme's value, for a pair. */
  dark?: string;
  /** The member it names, when it is a reference to another token (`Theme.accent`). */
  alias?: string;
}

/**
 * Reference chains followed; a longer one is a cycle or not a token.
 * @provenance cap
 */
const MAX_REFERENCE_DEPTH = 8;

const clamp = (value: number, max: number): number => Math.min(Math.max(value, 0), max);
const byte = (unit: number): number => Math.round(clamp(unit, 1) * 255);

const hex2 = (value: number): string => value.toString(16).padStart(2, "0");

/** A color as CSS: `#rrggbb`, or `rgba()` with an alpha below one. */
export function cssColor(color: Rgba): string {
  if (color.a >= 1) return `#${hex2(color.r)}${hex2(color.g)}${hex2(color.b)}`;
  return `rgba(${color.r}, ${color.g}, ${color.b}, ${Number(color.a.toFixed(3))})`;
}

/** A number as a CSS length in px, without float noise. */
export const cssPx = (value: number): string => `${Number(value.toFixed(3))}px`;

/** The callee of a call as the receiver it is called on and its name. */
export function splitCallee(fn: Expr): { base: Expr | null; name: string } | null {
  if (fn.k === "member") return { base: fn.base, name: fn.name };
  if (fn.k !== "path") return null;
  const name = fn.parts[fn.parts.length - 1]!;
  if (fn.parts.length === 1) return { base: null, name };
  return { base: { k: "path", parts: fn.parts.slice(0, -1), implicit: fn.implicit }, name };
}

const isComponent = (label: string | undefined, name: string): boolean =>
  !!label && label.toLowerCase().endsWith(name);

const unit = (value: Val | null): number | null => (value?.t === "num" ? value.v : null);

export interface TokenIndex {
  tokens: NativeToken[];
  /** The value an expression has, in the context of the type it is written in. */
  value(expr: Expr, owner: string): Val | null;
  /** The member a plain reference names (`Theme.ink`, `.brand`), when it is one. */
  reference(expr: Expr, owner: string): NativeToken | null;
}

/** What evaluating a member reads: every member by name, and the values already worked out. */
interface Resolver {
  byName: ReadonlyMap<string, SourceMember[]>;
  cache: Map<SourceMember, Val | null>;
}

/** The member `parts` names, written inside `owner`: the last part is the member, the rest the type. */
function lookup(
  r: Resolver,
  parts: string[],
  implicit: boolean,
  owner: string
): SourceMember | null {
  const name = parts[parts.length - 1]!;
  const candidates = r.byName.get(name) ?? [];
  if (implicit) {
    const extended = candidates.filter((member) => member.extension);
    return extended.length === 1 ? extended[0]! : null;
  }
  const written = parts.slice(0, -1).map((part) => (part === "Self" ? owner : part));
  if (written.length === 0) {
    for (let scope = owner; ; scope = scope.slice(0, scope.lastIndexOf("."))) {
      const hit = candidates.find((member) => member.owner === scope);
      if (hit) return hit;
      if (!scope.includes(".")) return null;
    }
  }
  const type = written.join(".");
  const last = written[written.length - 1]!;
  const hits = candidates.filter(
    (member) =>
      member.owner === type ||
      member.owner.endsWith(`.${type}`) ||
      member.owner.split(".").pop() === last
  );
  const owners = new Set(hits.map((member) => member.owner));
  return owners.size === 1 ? hits[0]! : null;
}

function memberValue(r: Resolver, member: SourceMember, depth: number): Val | null {
  if (r.cache.has(member)) return r.cache.get(member) ?? null;
  r.cache.set(member, null);
  const result = evaluate(r, member.value, member.owner, depth + 1);
  r.cache.set(member, result);
  return result;
}

type Args = ReadonlyArray<{ label?: string; value: Expr }>;

/** A color from its components (`red:green:blue:`, `white:`), whatever type is constructed. */
function colorCall(r: Resolver, args: Args, owner: string, depth: number): Val | null {
  const number = (match: (label: string | undefined) => boolean): number | null => {
    const arg = args.find((entry) => match(entry.label));
    return arg ? unit(evaluate(r, arg.value, owner, depth + 1)) : null;
  };
  const red = number((label) => isComponent(label, "red"));
  const green = number((label) => isComponent(label, "green"));
  const blue = number((label) => isComponent(label, "blue"));
  const alpha = clamp(number((label) => label === "alpha" || label === "opacity") ?? 1, 1);
  if (red !== null && green !== null && blue !== null) {
    return { t: "color", c: { r: byte(red), g: byte(green), b: byte(blue), a: alpha } };
  }
  const white = number((label) => isComponent(label, "white"));
  return white === null
    ? null
    : { t: "color", c: { r: byte(white), g: byte(white), b: byte(white), a: alpha } };
}

/** A call with one argument that is a hex literal or a hex string: a color, whatever the label. */
function hexCall(inner: Expr): Val | null {
  if (inner.k === "hex") return hexColor(inner.v);
  if (inner.k !== "str" || inner.parts.length !== 1 || typeof inner.parts[0] !== "string") {
    return null;
  }
  const match = /^#?([0-9a-f]{6})$/i.exec(inner.parts[0]);
  return match ? hexColor(Number.parseInt(match[1]!, 16)) : null;
}

function evalCall(
  r: Resolver,
  expr: Extract<Expr, { k: "call" }>,
  owner: string,
  depth: number
): Val | null {
  const callee = splitCallee(expr.fn);
  if (!callee) return null;
  const { base, name } = callee;
  const first = expr.args[0];
  if (base && name === "opacity" && first) {
    const color = evaluate(r, base, owner, depth + 1);
    const alpha = unit(evaluate(r, first.value, owner, depth + 1));
    return color?.t === "color" && alpha !== null
      ? { t: "color", c: { ...color.c, a: clamp(color.c.a * alpha, 1) } }
      : null;
  }
  const light = expr.args.find((arg) => arg.label === "light");
  const dark = expr.args.find((arg) => arg.label === "dark");
  if (light && dark) {
    const lightValue = evaluate(r, light.value, owner, depth + 1);
    const darkValue = evaluate(r, dark.value, owner, depth + 1);
    return lightValue && darkValue ? { t: "pair", light: lightValue, dark: darkValue } : null;
  }
  const built = colorCall(r, expr.args, owner, depth);
  if (built) return built;
  if (expr.args.length !== 1 || !first) return null;
  // `CGFloat(8)`, `Color(nsColor: X)`: a wrapper around the one value it holds.
  return hexCall(first.value) ?? evaluate(r, first.value, owner, depth + 1);
}

function arithmetic(op: string, left: number, right: number): number | null {
  if (op === "+") return left + right;
  if (op === "-") return left - right;
  if (op === "*") return left * right;
  return right === 0 ? null : left / right;
}

function field(base: Val, name: string): Val | null {
  if (base.t === "tuple") return base.items.get(name) ?? null;
  if (base.t === "pair" && (name === "light" || name === "dark")) return base[name];
  return null;
}

function evalPath(
  r: Resolver,
  expr: Extract<Expr, { k: "path" }>,
  owner: string,
  depth: number
): Val | null {
  const hit = lookup(r, expr.parts, expr.implicit, owner);
  if (hit) return memberValue(r, hit, depth);
  // `pair.light`: a tuple-valued member and the element it is read for.
  if (expr.parts.length >= 2) {
    const base = lookup(r, expr.parts.slice(0, -1), false, owner);
    const held = base ? memberValue(r, base, depth) : null;
    if (held) return field(held, expr.parts[expr.parts.length - 1]!);
  }
  return builtin(expr.parts);
}

function evalTuple(
  r: Resolver,
  expr: Extract<Expr, { k: "tuple" }>,
  owner: string,
  depth: number
): Val | null {
  const items = new Map<string, Val>();
  for (const item of expr.items) {
    const resolved = evaluate(r, item.value, owner, depth + 1);
    if (item.label && resolved) items.set(item.label, resolved);
  }
  return items.size > 0 ? { t: "tuple", items } : null;
}

function evaluate(r: Resolver, expr: Expr, owner: string, depth = 0): Val | null {
  if (depth > MAX_REFERENCE_DEPTH) return null;
  switch (expr.k) {
    case "num":
      return { t: "num", v: expr.v };
    case "neg": {
      const inner = unit(evaluate(r, expr.of, owner, depth + 1));
      return inner === null ? null : { t: "num", v: -inner };
    }
    case "bin": {
      const left = unit(evaluate(r, expr.left, owner, depth + 1));
      const right = unit(evaluate(r, expr.right, owner, depth + 1));
      const result = left === null || right === null ? null : arithmetic(expr.op, left, right);
      return result === null ? null : { t: "num", v: result };
    }
    case "ternary":
      return evaluate(r, expr.yes, owner, depth + 1);
    case "call":
      return evalCall(r, expr, owner, depth);
    case "tuple":
      return evalTuple(r, expr, owner, depth);
    case "member": {
      const base = evaluate(r, expr.base, owner, depth + 1);
      return base ? field(base, expr.name) : null;
    }
    case "path":
      return evalPath(r, expr, owner, depth);
    default:
      return null;
  }
}

export function createTokenIndex(members: readonly SourceMember[]): TokenIndex {
  const byName = new Map<string, SourceMember[]>();
  for (const member of members) {
    byName.set(member.name, [...(byName.get(member.name) ?? []), member]);
  }
  const r: Resolver = { byName, cache: new Map() };
  const tokens: NativeToken[] = [];
  for (const member of members) {
    const token = tokenOf(member, memberValue(r, member, 0));
    if (token) tokens.push(token);
  }
  return {
    tokens,
    value: (expr, owner) => evaluate(r, expr, owner),
    reference(expr, owner) {
      if (expr.k !== "path") return null;
      const hit = lookup(r, expr.parts, expr.implicit, owner);
      return hit
        ? (tokens.find((token) => token.owner === hit.owner && token.name === hit.name) ?? null)
        : null;
    }
  };
}

function hexColor(rgb: number): Val {
  return { t: "color", c: { r: (rgb >> 16) & 255, g: (rgb >> 8) & 255, b: rgb & 255, a: 1 } };
}

/** The colors the platform names itself (`Color.white`), which no codebase declares. */
function builtin(parts: readonly string[]): Val | null {
  const [type, name] = parts.slice(-2);
  if (parts.length < 2 || !type || !name || !/^(?:Color|NSColor|UIColor)$/.test(type)) return null;
  if (name === "white") return { t: "color", c: { r: 255, g: 255, b: 255, a: 1 } };
  if (name === "black") return { t: "color", c: { r: 0, g: 0, b: 0, a: 1 } };
  if (name === "clear") return { t: "color", c: { r: 0, g: 0, b: 0, a: 0 } };
  return null;
}

function formatted(
  val: Val | null,
  member: SourceMember
): Pick<NativeToken, "kind" | "value" | "dark"> | null {
  if (!val) return null;
  if (val.t === "color") return { kind: "color", value: cssColor(val.c) };
  if (val.t === "pair" && val.light.t === "color" && val.dark.t === "color") {
    return { kind: "color", value: cssColor(val.light.c), dark: cssColor(val.dark.c) };
  }
  if (val.t !== "num") return null;
  // A `CGFloat` is a length unless it is a ratio below one (a line-spacing factor); a number of any other type is only a number until a component uses it as a length.
  const ratio = val.v > 0 && val.v < 1;
  return member.type === "CGFloat" && !ratio
    ? { kind: "length", value: cssPx(val.v) }
    : { kind: "number", value: String(Number(val.v.toFixed(3))) };
}

function tokenOf(member: SourceMember, val: Val | null): NativeToken | null {
  const form = formatted(val, member);
  if (!form) return null;
  const alias = member.value.k === "path" ? member.value.parts.join(".") : undefined;
  return {
    owner: member.owner,
    name: member.name,
    file: member.file,
    ...form,
    ...(alias ? { alias } : {})
  };
}
