import { isRecord } from "../../utils/unknown-record.js";
import { asNode, nodesOf, type AstNode } from "./ast-node.js";

/**
 * Readers for the fields of Svelte's modern AST (`parse(…, { modern: true })`)
 * that more than one of this importer's Svelte readers needs.
 */

/** The nodes of a fragment-like field (`{ nodes: […] }`). */
export const fragmentNodes = (value: unknown): AstNode[] =>
  isRecord(value) ? nodesOf(value.nodes) : [];

/** The identifier at the root of an expression (`children?.()` → `children`, `props.title` → `props`). */
export function rootIdentifier(value: unknown, depth = 0): string | null {
  const node = asNode(value);
  if (!node || depth > 6) return null;
  if (node.type === "Identifier") return typeof node.name === "string" ? node.name : null;
  for (const field of ["callee", "expression", "object"]) {
    const found = rootIdentifier(node[field], depth + 1);
    if (found) return found;
  }
  return null;
}

/** The text of an attribute's literal pieces; null for a bare attribute, "" when only expressions. */
export function attributeText(value: unknown): string | null {
  if (value === true) return null;
  const parts = nodesOf(value);
  return parts
    .flatMap((part) => (part.type === "Text" && typeof part.data === "string" ? [part.data] : []))
    .join("")
    .trim();
}
