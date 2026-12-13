import type { Node } from "web-tree-sitter";

/**
 * A Swift expression as plain data: what the token reader and the view
 * recreation need from a syntax tree, so the tree can be freed before anything
 * is resolved across files. Only the shapes those two readers use are kept;
 * everything else is `other` with its source text.
 */

export interface Arg {
  label?: string;
  value: Expr;
}

export interface Closure {
  /** The argument label of a labeled trailing closure (`label: { … }`). */
  label?: string;
  params: string[];
  body: Expr[];
}

export type Expr =
  | { k: "num"; v: number }
  | { k: "str"; parts: Array<string | Expr> }
  | { k: "hex"; v: number }
  | { k: "bool"; v: boolean }
  /** `Theme.ink`, or `.secondary` (implicit: the type comes from the context). */
  | { k: "path"; parts: string[]; implicit: boolean }
  | { k: "member"; base: Expr; name: string }
  | { k: "call"; fn: Expr; args: Arg[]; closures: Closure[] }
  | { k: "tuple"; items: Arg[] }
  | { k: "array"; items: Expr[] }
  | { k: "bin"; op: string; left: Expr; right: Expr }
  | { k: "neg"; of: Expr }
  | { k: "ternary"; yes: Expr; no: Expr }
  /** Every branch of an `if` / `else if` / `else` chain, or of a `switch`. */
  | { k: "branch"; branches: Expr[][] }
  | { k: "other"; text: string };

/**
 * Longest source text kept for an expression this reader does not model.
 * @provenance cap
 */
const MAX_OTHER_TEXT = 120;
/**
 * Nesting depth read; a deeper expression is not a token or a modifier chain.
 * @provenance cap
 */
const MAX_DEPTH = 80;

const named = (node: Node): Node[] => node.namedChildren.filter((child): child is Node => !!child);

const other = (node: Node): Expr => ({ k: "other", text: node.text.slice(0, MAX_OTHER_TEXT) });

function stringOf(node: Node, depth: number): Expr {
  const parts: Array<string | Expr> = [];
  for (const child of named(node)) {
    if (child.type === "interpolated_expression") {
      const value = child.childForFieldName("value") ?? named(child)[0];
      if (value) parts.push(toExpr(value, depth + 1));
    } else if (child.type.endsWith("_text") || child.type === "str_escaped_char") {
      parts.push(child.text);
    }
  }
  return { k: "str", parts };
}

/** `a.b.c` as identifier parts, when the chain is only identifiers. */
function pathParts(node: Node): string[] | null {
  if (node.type === "simple_identifier") return [node.text];
  if (node.type === "self_expression") return ["self"];
  if (node.type !== "navigation_expression") return null;
  const target = node.childForFieldName("target");
  const suffix = node.childForFieldName("suffix")?.childForFieldName("suffix");
  const base = target ? pathParts(target) : null;
  return base && suffix ? [...base, suffix.text] : null;
}

function argsOf(valueArguments: Node | null, depth: number): Arg[] {
  if (!valueArguments) return [];
  return named(valueArguments)
    .filter((child) => child.type === "value_argument")
    .map((arg) => {
      const label = arg.childForFieldName("name")?.text;
      const value = arg.childForFieldName("value");
      return {
        ...(label ? { label } : {}),
        value: value ? toExpr(value, depth + 1) : ({ k: "other", text: arg.text } as Expr)
      };
    });
}

function closureOf(node: Node, label: string | undefined, depth: number): Closure {
  const params = named(node)
    .flatMap((child) => (child.type === "lambda_function_type" ? named(child) : []))
    .flatMap((child) => named(child))
    .flatMap((child) => child.childForFieldName("name")?.text ?? []);
  return {
    ...(label ? { label } : {}),
    params,
    body: statementsOf(node, depth + 1)
  };
}

/** The statements of a closure, branch or computed property body. */
export function statementsOf(node: Node, depth = 0): Expr[] {
  const list = named(node).find((child) => child.type === "statements");
  return list ? named(list).map((child) => toExpr(child, depth + 1)) : [];
}

function callOf(node: Node, depth: number): Expr {
  const fnNode = node.namedChildren.find((child) => child && child.type !== "call_suffix");
  const suffixes = named(node).filter((child) => child.type === "call_suffix");
  if (!fnNode || suffixes.length === 0) return other(node);
  const args: Arg[] = [];
  const closures: Closure[] = [];
  let label: string | undefined;
  for (const suffix of suffixes) {
    for (const child of named(suffix)) {
      if (child.type === "value_arguments") args.push(...argsOf(child, depth));
      else if (child.type === "lambda_literal") {
        closures.push(closureOf(child, label, depth));
        label = undefined;
      } else if (child.type === "simple_identifier") label = child.text;
    }
  }
  return { k: "call", fn: toExpr(fnNode, depth + 1), args, closures };
}

function branchOf(node: Node, depth: number): Expr {
  const branches: Expr[][] = [];
  if (node.type === "switch_statement") {
    for (const entry of named(node).filter((child) => child.type === "switch_entry")) {
      branches.push(statementsOf(entry, depth));
    }
    return { k: "branch", branches };
  }
  let current: Node | null = node;
  while (current && current.type === "if_statement") {
    const own = named(current).find((child) => child.type === "statements");
    branches.push(own ? named(own).map((child) => toExpr(child, depth + 1)) : []);
    const children: Node[] = current.children.filter((child): child is Node => !!child);
    const at: number = children.findIndex((child) => child.type === "else");
    const rest: Node[] = at < 0 ? [] : children.slice(at + 1);
    const chained: Node | undefined = rest.find((child) => child.type === "if_statement");
    if (chained) {
      current = chained;
      continue;
    }
    const tail = rest.find((child) => child.type === "statements");
    if (tail) branches.push(named(tail).map((child) => toExpr(child, depth + 1)));
    current = null;
  }
  return { k: "branch", branches };
}

function numberOf(node: Node): Expr {
  const text = node.text.replace(/_/g, "");
  if (node.type === "hex_literal") return { k: "hex", v: Number.parseInt(text.slice(2), 16) };
  const value = Number(text);
  return Number.isFinite(value) ? { k: "num", v: value } : other(node);
}

/** A syntax node as an `Expr`; every shape the readers do not model is `other`. */
export function toExpr(node: Node, depth = 0): Expr {
  if (depth > MAX_DEPTH) return other(node);
  switch (node.type) {
    case "integer_literal":
    case "real_literal":
    case "hex_literal":
      return numberOf(node);
    case "boolean_literal":
      return { k: "bool", v: node.text === "true" };
    case "line_string_literal":
      return stringOf(node, depth);
    case "simple_identifier":
    case "self_expression":
      return { k: "path", parts: [node.text], implicit: false };
    case "navigation_expression": {
      const parts = pathParts(node);
      if (parts) return { k: "path", parts, implicit: false };
      const target = node.childForFieldName("target");
      const name = node.childForFieldName("suffix")?.childForFieldName("suffix")?.text;
      return target && name ? { k: "member", base: toExpr(target, depth + 1), name } : other(node);
    }
    case "prefix_expression": {
      const operation = node.childForFieldName("operation")?.text;
      const target = node.childForFieldName("target");
      if (!target) return other(node);
      if (operation === ".") {
        return { k: "path", parts: [target.text], implicit: true };
      }
      return operation === "-" ? { k: "neg", of: toExpr(target, depth + 1) } : other(node);
    }
    case "call_expression":
      return callOf(node, depth);
    case "tuple_expression": {
      const items: Arg[] = [];
      let label: string | undefined;
      for (let at = 0; at < node.childCount; at += 1) {
        const child = node.child(at);
        if (!child?.isNamed) continue;
        if (node.fieldNameForChild(at) === "name") {
          label = child.text;
          continue;
        }
        items.push({ ...(label ? { label } : {}), value: toExpr(child, depth + 1) });
        label = undefined;
      }
      const only = items.length === 1 ? items[0] : undefined;
      return only && !only.label ? only.value : { k: "tuple", items };
    }
    case "array_literal":
      return { k: "array", items: named(node).map((child) => toExpr(child, depth + 1)) };
    case "multiplicative_expression":
    case "additive_expression": {
      const left = node.childForFieldName("lhs");
      const right = node.childForFieldName("rhs");
      const op = node.childForFieldName("op")?.text;
      return left && right && op
        ? { k: "bin", op, left: toExpr(left, depth + 1), right: toExpr(right, depth + 1) }
        : other(node);
    }
    case "ternary_expression": {
      const yes = node.childForFieldName("if_true");
      const no = node.childForFieldName("if_false");
      return yes && no
        ? { k: "ternary", yes: toExpr(yes, depth + 1), no: toExpr(no, depth + 1) }
        : other(node);
    }
    case "parenthesized_expression": {
      const inner = named(node)[0];
      return inner ? toExpr(inner, depth + 1) : other(node);
    }
    case "if_statement":
    case "switch_statement":
      return branchOf(node, depth);
    default:
      return other(node);
  }
}

/** `expr` and every expression inside it, outermost first. */
export function walk(expr: Expr, visit: (inner: Expr) => void): void {
  visit(expr);
  switch (expr.k) {
    case "str":
      for (const part of expr.parts) if (typeof part !== "string") walk(part, visit);
      break;
    case "member":
      walk(expr.base, visit);
      break;
    case "call":
      walk(expr.fn, visit);
      for (const arg of expr.args) walk(arg.value, visit);
      for (const closure of expr.closures) for (const stmt of closure.body) walk(stmt, visit);
      break;
    case "tuple":
      for (const item of expr.items) walk(item.value, visit);
      break;
    case "array":
      for (const item of expr.items) walk(item, visit);
      break;
    case "bin":
      walk(expr.left, visit);
      walk(expr.right, visit);
      break;
    case "neg":
      walk(expr.of, visit);
      break;
    case "ternary":
      walk(expr.yes, visit);
      walk(expr.no, visit);
      break;
    case "branch":
      for (const branch of expr.branches) for (const stmt of branch) walk(stmt, visit);
      break;
    default:
      break;
  }
}

/** A literal or a plain reference as it is written (`"Save"`, `.primary`, `Theme.ink`, `12`); undefined for anything computed. */
export function exprText(expr: Expr): string | undefined {
  switch (expr.k) {
    case "num":
      return String(expr.v);
    case "bool":
      return String(expr.v);
    case "str":
      return expr.parts.every((part) => typeof part === "string")
        ? JSON.stringify(expr.parts.join(""))
        : undefined;
    case "path":
      return `${expr.implicit ? "." : ""}${expr.parts.join(".")}`;
    default:
      return undefined;
  }
}
