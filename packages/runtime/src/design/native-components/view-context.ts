import type { Expr } from "./swift-expr.js";
import type { ViewDecl } from "./swift-read.js";
import { cssColor, cssPx, splitCallee, type NativeToken, type TokenIndex } from "./tokens.js";

/**
 * What the recreation of one view reads while it is built: the tokens, the
 * other views of the codebase, the props the caller bound, and the tokens and
 * unreproduced parts it met on the way. Values are resolved here once, so a
 * modifier handler asks for "this expression as a color / length / text".
 */

/** A prop of the view being built: the caller's expression (read in the caller's scope), or its trailing closure. */
export type Bound = { expr: Expr; env: Env } | { stmts: Expr[]; env: Env };

export interface ViewContext {
  index: TokenIndex;
  views: ReadonlyMap<string, ViewDecl>;
  /** The CSS custom property a token is written as. */
  cssName: (token: NativeToken) => string;
  /** Tokens this component reads (by `owner.name`). */
  used: Map<string, NativeToken>;
  /** What each token is used for, over every component: token key → usage group → count. */
  usage: Map<string, Map<string, number>>;
  /** Parts of the view the recreation does not carry, one short line each. */
  notes: Set<string>;
  /** Other views of the codebase this component inlined. */
  inlined: Set<string>;
}

export interface Env {
  ctx: ViewContext;
  view: ViewDecl;
  scope: ReadonlyMap<string, Bound>;
  /** Views inlined so far. */
  depth: number;
}

/**
 * Notes kept per component.
 * @provenance cap
 */
const MAX_NOTES = 8;

export function note(env: Env, text: string): void {
  if (env.ctx.notes.size < MAX_NOTES) env.ctx.notes.add(text);
}

export const tokenKey = (token: NativeToken): string => `${token.owner}.${token.name}`;

function use(env: Env, token: NativeToken, group: string): void {
  const key = tokenKey(token);
  env.ctx.used.set(key, token);
  const groups = env.ctx.usage.get(key) ?? new Map<string, number>();
  groups.set(group, (groups.get(group) ?? 0) + 1);
  env.ctx.usage.set(key, groups);
}

/** The expression a prop name is bound to in this scope, and the scope it is read in. */
function bound(expr: Expr, env: Env): { expr: Expr; env: Env } | null {
  if (expr.k !== "path" || expr.implicit || expr.parts.length !== 1) return null;
  const hit = env.scope.get(expr.parts[0]!);
  return hit && "expr" in hit ? hit : null;
}

const tokenVar = (env: Env, token: NativeToken, fallback: string): string =>
  `var(${env.ctx.cssName(token)}, ${fallback})`;

/** An expression as a CSS color, naming the token it reads; null when it is not a color the code states. */
export function colorCss(expr: Expr, env: Env, group: string): string | null {
  const hit = bound(expr, env);
  if (hit) return colorCss(hit.expr, hit.env, group);
  const token = env.ctx.index.reference(expr, env.view.name);
  if (token?.kind === "color") {
    use(env, token, group);
    return tokenVar(env, token, token.value);
  }
  const callee = expr.k === "call" ? splitCallee(expr.fn) : null;
  if (expr.k === "call" && callee?.base && callee.name === "opacity") {
    const base = colorCss(callee.base, env, group);
    const amount = expr.args[0] ? numberOf(expr.args[0].value, env) : null;
    if (base && amount !== null) {
      return `color-mix(in srgb, ${base} ${Number((amount * 100).toFixed(1))}%, transparent)`;
    }
  }
  const value = env.ctx.index.value(
    expr.k === "path" && expr.implicit
      ? { k: "path", parts: ["Color", ...expr.parts], implicit: false }
      : expr,
    env.view.name
  );
  if (value?.t === "color") return cssColor(value.c);
  if (value?.t === "pair" && value.light.t === "color") return cssColor(value.light.c);
  return null;
}

/** An expression as a number, reading tokens and the caller's props. */
export function numberOf(expr: Expr, env: Env): number | null {
  const hit = bound(expr, env);
  if (hit) return numberOf(hit.expr, hit.env);
  const value = env.ctx.index.value(expr, env.view.name);
  return value?.t === "num" ? value.v : null;
}

/** An expression as a CSS length in px, naming the token it reads. */
export function lengthCss(expr: Expr, env: Env, group: string): string | null {
  const hit = bound(expr, env);
  if (hit) return lengthCss(hit.expr, hit.env, group);
  const token = env.ctx.index.reference(expr, env.view.name);
  if (token && (token.kind === "length" || token.kind === "number")) {
    use(env, token, group);
    const px = cssPx(Number.parseFloat(token.value));
    return tokenVar(env, token, px);
  }
  const value = numberOf(expr, env);
  return value === null ? null : cssPx(value);
}

/** An expression as the text a recreation shows: a string literal as written, a prop as its sample, anything else as `{what}`. */
export function textOf(expr: Expr, env: Env): string {
  const hit = bound(expr, env);
  if (hit) return textOf(hit.expr, hit.env);
  switch (expr.k) {
    case "str":
      return expr.parts
        .map((part) => (typeof part === "string" ? part : textOf(part, env)))
        .join("");
    case "num":
      return String(expr.v);
    case "path":
      return `{${expr.parts.join(".")}}`;
    default:
      return "{…}";
  }
}
