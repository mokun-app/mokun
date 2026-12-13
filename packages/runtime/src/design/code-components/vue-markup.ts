import { asRecord, isRecord } from "../../utils/unknown-record.js";
import { MAX_DEPTH, MAX_NODES, type JsxAttr, type JsxNode } from "./jsx.js";

/**
 * The markup of a Vue template as the same plain data a React component's JSX
 * becomes (`jsx.ts`), read from the template's syntax tree: elements with the
 * attributes whose value is written out (a `:bound` or `@event` attribute is a
 * directive and is left out), text, and slots where a value is computed —
 * `{{ label }}` names the prop, `<slot />` is `children`. A child component,
 * a `<template>`, a `v-if` or a `v-for` element shows what it wraps; an
 * element of a `v-else` branch is left out. Nothing here runs it.
 */

/**
 * Node types of Vue's template tree (`NodeTypes` of `@vue/compiler-core`).
 * @provenance external
 */
const ELEMENT = 1;
/** @provenance external */
const TEXT = 2;
/** @provenance external */
const INTERPOLATION = 5;
/** @provenance external */
const ATTRIBUTE = 6;
/** @provenance external */
const DIRECTIVE = 7;
/**
 * Element kinds (`ElementTypes`): a plain element, a component, `<slot>`, `<template>`.
 * @provenance external
 */
const PLAIN = 0;
/** @provenance external */
const SLOT = 2;

interface Budget {
  nodes: number;
}

/** A node of Vue's template tree: its `type` is a number, unlike the script trees'. */
type Tree = Record<string, unknown>;

const treesOf = (value: unknown): Tree[] => (Array.isArray(value) ? value.filter(isRecord) : []);

const typeOf = (node: Tree): number => (typeof node.type === "number" ? node.type : -1);

/** The `{ type: ATTRIBUTE }` props of an element, with their literal text. */
const attributes = (element: Tree): Tree[] =>
  treesOf(element.props).filter((prop) => typeOf(prop) === ATTRIBUTE);

function attrsOf(element: Tree): JsxAttr[] {
  return attributes(element).flatMap((attr): JsxAttr[] => {
    const name = typeof attr.name === "string" ? attr.name : "";
    const value = asRecord(attr.value)?.content;
    if (!name) return [];
    if (value === undefined) return [{ name, value: null }];
    return typeof value === "string" && value !== "" ? [{ name, value }] : [];
  });
}

const isElseBranch = (element: Tree): boolean =>
  treesOf(element.props).some(
    (prop) => typeOf(prop) === DIRECTIVE && (prop.name === "else" || prop.name === "else-if")
  );

/** The identifier an expression starts with (`label`, `props.title` → `props`). */
const leadingIdentifier = (expression: unknown): string | null => {
  const content = asRecord(expression)?.content;
  return typeof content === "string"
    ? (content.match(/^\s*([A-Za-z_$][\w$]*)/)?.[1] ?? null)
    : null;
};

/** The static `name` of a `<slot>`; `children` for the default one. */
function slotName(element: Tree): string {
  const given = attributes(element).find((attr) => attr.name === "name");
  const value = asRecord(given?.value)?.content;
  return typeof value === "string" && value ? value : "children";
}

function read(nodes: readonly Tree[], budget: Budget, depth: number): JsxNode[] {
  if (depth > MAX_DEPTH) return [];
  return nodes.flatMap((node): JsxNode[] => {
    if (budget.nodes >= MAX_NODES) return [];
    budget.nodes += 1;
    const type = typeOf(node);
    if (type === TEXT) {
      const text = typeof node.content === "string" ? node.content.replace(/\s+/g, " ") : "";
      return text.trim() ? [{ kind: "text", text }] : [];
    }
    if (type === INTERPOLATION) {
      return [{ kind: "slot", name: leadingIdentifier(node.content) ?? "value" }];
    }
    if (type !== ELEMENT || isElseBranch(node)) return [];
    if (node.tagType === SLOT) return [{ kind: "slot", name: slotName(node) }];
    const children = read(treesOf(node.children), budget, depth + 1);
    const tag = typeof node.tag === "string" ? node.tag : "";
    if (node.tagType !== PLAIN || !tag) return children;
    return [{ kind: "element", tag, attrs: attrsOf(node), children }];
  });
}

/** The markup of a parsed template's root node. */
export const vueMarkup = (root: Tree): JsxNode[] => read(treesOf(root.children), { nodes: 0 }, 0);
