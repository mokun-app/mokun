import type { Node } from "web-tree-sitter";

/**
 * The markup a React component returns, read from its syntax tree as plain
 * data: intrinsic elements with the attributes whose value is written out, the
 * text between them, and slots where a value is computed (`{children}`,
 * `{title}`). Classes are the unconditional string pieces of a `className`
 * expression — a literal, a template's fixed parts, the fixed arguments of a
 * class-joining call — and the first string argument of a local helper call
 * (a variant builder's base). Nothing here runs the component.
 */

export type JsxNode =
  | { kind: "element"; tag: string; attrs: JsxAttr[]; children: JsxNode[] }
  | { kind: "text"; text: string }
  /** A computed child: `children` for `{children}` or `{props.children}`, else the prop's name. */
  | { kind: "slot"; name: string };

export interface JsxAttr {
  /** The attribute as React names it (`className`, `htmlFor`, `aria-label`). */
  name: string;
  /** Its written-out value; null for a bare attribute (`disabled`). */
  value: string | null;
}

/**
 * Nodes and depth read from one component's markup.
 * @provenance cap
 */
export const MAX_NODES = 400;
/** @provenance cap */
export const MAX_DEPTH = 16;

export interface JsxScope {
  /** Top-level constants of the module: a string, or the first string argument of the call that built them. */
  strings: ReadonlyMap<string, string>;
}

interface Budget {
  nodes: number;
}

const FUNCTION_KINDS = new Set(["arrow_function", "function_expression", "function_declaration"]);
export const JSX_KINDS = new Set(["jsx_element", "jsx_self_closing_element", "jsx_fragment"]);

const unquote = (node: Node): string => node.text.slice(1, -1);

/** The fixed text of a string literal (without escapes resolved beyond the quotes) or a template's literal parts. */
function stringPiece(node: Node): string | null {
  if (node.type === "string") return unquote(node);
  if (node.type === "template_string") {
    return node.namedChildren
      .filter((part): part is Node => part?.type === "string_fragment" || false)
      .map((part) => part.text)
      .join(" ");
  }
  return null;
}

/** Fixed class pieces of an expression, in order. */
function classPieces(node: Node, scope: JsxScope, out: string[], depth = 0): void {
  if (depth > 6) return;
  const piece = stringPiece(node);
  if (piece !== null) {
    out.push(piece);
    return;
  }
  switch (node.type) {
    case "parenthesized_expression":
    case "jsx_expression":
    case "as_expression":
    case "satisfies_expression": {
      const inner = node.namedChildren.find((child) => child !== null);
      if (inner) classPieces(inner, scope, out, depth + 1);
      return;
    }
    case "identifier": {
      const known = scope.strings.get(node.text);
      if (known) out.push(known);
      return;
    }
    case "binary_expression": {
      if (node.childForFieldName("operator")?.text !== "+") return;
      for (const side of ["left", "right"]) {
        const part = node.childForFieldName(side);
        if (part) classPieces(part, scope, out, depth + 1);
      }
      return;
    }
    case "call_expression": {
      const callee = node.childForFieldName("function");
      const args = node.childForFieldName("arguments");
      // A local helper (`const button = cva("base", …)`): its base string.
      const base = callee?.type === "identifier" ? scope.strings.get(callee.text) : undefined;
      if (base) out.push(base);
      else
        for (const arg of args?.namedChildren ?? [])
          if (arg) classPieces(arg, scope, out, depth + 1);
      return;
    }
    default:
  }
}

/** The unconditional classes of a `className` expression, whitespace-normalized. */
export function staticClasses(node: Node, scope: JsxScope): string {
  const pieces: string[] = [];
  classPieces(node, scope, pieces);
  return [...new Set(pieces.join(" ").split(/\s+/).filter(Boolean))].join(" ");
}

function tagOf(node: Node): string {
  const name = node.childForFieldName("name");
  return name ? name.text : "";
}

function attributeOf(node: Node, scope: JsxScope): JsxAttr | null {
  const [key, value] = node.namedChildren;
  if (!key || (key.type !== "property_identifier" && key.type !== "jsx_namespace_name"))
    return null;
  const name = key.text;
  if (!value) return { name, value: null };
  if (value.type === "string") return { name, value: unquote(value) };
  if (value.type === "jsx_expression") {
    const inner = value.namedChildren.find((child) => child !== null);
    if (name === "className" && inner) {
      const classes = staticClasses(inner, scope);
      return classes ? { name, value: classes } : null;
    }
    if (inner && (inner.type === "string" || inner.type === "number")) {
      return { name, value: inner.type === "string" ? unquote(inner) : inner.text };
    }
  }
  return null;
}

/** `children` for `{children}` / `{props.children}`, the identifier for `{title}` / `{props.title}`, else null. */
function slotOf(expression: Node): string | null {
  const inner = expression.namedChildren.find((child) => child !== null);
  if (!inner) return null;
  if (inner.type === "identifier") return inner.text;
  if (inner.type === "member_expression") {
    const property = inner.childForFieldName("property");
    return property?.type === "property_identifier" ? property.text : null;
  }
  return null;
}

function elementOf(node: Node, scope: JsxScope, budget: Budget, depth: number): JsxNode[] {
  const open =
    node.type === "jsx_element"
      ? node.namedChildren.find((child) => child?.type === "jsx_opening_element")
      : node;
  const tag = open && node.type !== "jsx_fragment" ? tagOf(open) : "";
  const attrs =
    open && node.type !== "jsx_fragment"
      ? open.namedChildren.flatMap((child): JsxAttr[] => {
          const attr = child?.type === "jsx_attribute" ? attributeOf(child, scope) : null;
          return attr ? [attr] : [];
        })
      : [];
  const children =
    node.type === "jsx_self_closing_element" ? [] : childrenOf(node, scope, budget, depth + 1);
  // An intrinsic element is markup; a component, a member tag or a fragment is only its children.
  if (tag !== "" && /^[a-z][\w-]*$/.test(tag)) return [{ kind: "element", tag, attrs, children }];
  return children;
}

function childrenOf(node: Node, scope: JsxScope, budget: Budget, depth: number): JsxNode[] {
  const out: JsxNode[] = [];
  if (depth > MAX_DEPTH) return out;
  for (const child of node.namedChildren) {
    if (!child || budget.nodes <= 0) break;
    budget.nodes -= 1;
    if (child.type === "jsx_text") {
      const text = child.text.replace(/\s+/g, " ").trim();
      if (text) out.push({ kind: "text", text });
    } else if (child.type === "jsx_expression") {
      const slot = slotOf(child);
      if (slot) out.push({ kind: "slot", name: slot });
      else
        for (const inner of child.namedChildren)
          if (inner && JSX_KINDS.has(inner.type))
            out.push(...elementOf(inner, scope, budget, depth + 1));
    } else if (JSX_KINDS.has(child.type)) {
      out.push(...elementOf(child, scope, budget, depth));
    }
  }
  return out;
}

/** The first JSX a function body writes, in source order. */
export function firstJsx(fn: Node): Node | null {
  const body = fn.childForFieldName("body");
  const search = body ?? fn;
  if (JSX_KINDS.has(search.type)) return search;
  const found = search.descendantsOfType([...JSX_KINDS]).find((node) => node !== null);
  return found ?? null;
}

/** The markup of a component's function as plain data; empty when it writes no intrinsic element. */
export function readJsx(fn: Node, scope: JsxScope): JsxNode[] {
  if (!FUNCTION_KINDS.has(fn.type)) return [];
  const root = firstJsx(fn);
  return root ? elementOf(root, scope, { nodes: MAX_NODES }, 0) : [];
}
