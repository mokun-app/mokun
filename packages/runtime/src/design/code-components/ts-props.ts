import type { ComponentProp } from "../design-system-components.js";
import { asNode, nodesOf, type AstNode } from "./ast-node.js";
import { clip, MAX_TYPE_CHARS, MAX_VALUES } from "./props.js";

/**
 * Props read from TypeScript types in a single-file component's script
 * (`svelte-props.ts`, `vue-props.ts`), whatever parser built the tree
 * (acorn-typescript, Babel): the members of an inline type or of an interface
 * / alias of the same file, a member's optionality and, for a union of string
 * literals, its values. Types from other files are not followed.
 */

export type LocalTypes = ReadonlyMap<string, AstNode>;

/** The name an identifier or a string key spells. */
export const keyName = (key: unknown): string | null => {
  const node = asNode(key);
  if (!node) return null;
  if (node.type === "Identifier" && typeof node.name === "string") return node.name;
  return (node.type === "Literal" || node.type === "StringLiteral") &&
    typeof node.value === "string"
    ? node.value
    : null;
};

export const slice = (source: string, node: AstNode): string => source.slice(node.start, node.end);

export function literalValues(type: AstNode | null, types: LocalTypes, depth = 0): string[] {
  if (!type || depth > 3) return [];
  if (type.type === "TSLiteralType") {
    const literal = asNode(type.literal);
    return typeof literal?.value === "string" ? [literal.value] : [];
  }
  if (type.type === "TSUnionType") {
    return nodesOf(type.types).flatMap((part) => literalValues(part, types, depth + 1));
  }
  if (type.type === "TSTypeReference") {
    const name = keyName(type.typeName);
    return name ? literalValues(types.get(name) ?? null, types, depth + 1) : [];
  }
  return [];
}

/** The property signatures a props type spells out, following local interfaces, aliases and intersections. */
export function membersOf(
  type: AstNode | null,
  types: LocalTypes,
  seen: Set<string>,
  depth = 0
): AstNode[] {
  if (!type || depth > 3) return [];
  switch (type.type) {
    case "TSTypeLiteral":
      return nodesOf(type.members).filter((member) => member.type === "TSPropertySignature");
    case "TSInterfaceBody":
      return nodesOf(type.body).filter((member) => member.type === "TSPropertySignature");
    case "TSIntersectionType":
      return nodesOf(type.types).flatMap((part) => membersOf(part, types, seen, depth + 1));
    case "TSTypeReference": {
      const name = keyName(type.typeName);
      if (!name || seen.has(name)) return [];
      seen.add(name);
      return membersOf(types.get(name) ?? null, types, seen, depth + 1);
    }
    default:
      return [];
  }
}

/** The interfaces and type aliases a script declares, by name. */
export function localTypes(body: readonly AstNode[]): Map<string, AstNode> {
  const types = new Map<string, AstNode>();
  for (const stmt of body) {
    const declared = stmt.type === "ExportNamedDeclaration" ? asNode(stmt.declaration) : stmt;
    const name = keyName(declared?.id);
    if (!declared || !name) continue;
    if (declared.type === "TSInterfaceDeclaration") {
      const inner = asNode(declared.body);
      if (inner) types.set(name, inner);
    } else if (declared.type === "TSTypeAliasDeclaration") {
      const inner = asNode(declared.typeAnnotation);
      if (inner) types.set(name, inner);
    }
  }
  return types;
}

export const annotationOf = (holder: AstNode): AstNode | null =>
  asNode(asNode(holder.typeAnnotation)?.typeAnnotation);

/** The written-out type, one line and clipped. */
export const typeText = (source: string, type: AstNode): string =>
  clip(slice(source, type).replace(/\s+/g, " "), MAX_TYPE_CHARS);

export function typedProp(
  member: AstNode,
  source: string,
  types: LocalTypes
): ComponentProp | null {
  const name = keyName(member.key);
  if (!name) return null;
  const type = annotationOf(member);
  const values = literalValues(type, types).slice(0, MAX_VALUES);
  return {
    name,
    ...(type ? { type: typeText(source, type) } : {}),
    required: member.optional !== true,
    ...(values.length > 0 ? { values } : {})
  };
}

/** The props of a props type: its members read as props. */
export const typedProps = (
  type: AstNode | null,
  source: string,
  types: LocalTypes
): ComponentProp[] =>
  membersOf(type, types, new Set()).flatMap((member) => typedProp(member, source, types) ?? []);
