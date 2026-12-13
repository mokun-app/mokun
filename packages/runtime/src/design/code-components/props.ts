import type { Node } from "web-tree-sitter";

import type { ComponentProp } from "../design-system-components.js";
import { truncateWithin } from "../../utils/text-utils.js";

/**
 * The props a component function takes, from what the source declares: the
 * destructured names with their defaults, and the members of the type the
 * first parameter (or a wrapper's type argument) names — an inline object
 * type, or an interface / alias of the same module. A member whose type is a
 * union of string literals lists its values. Types of other modules are not
 * followed.
 */

/**
 * Props listed per component; the source has the rest.
 * @provenance cap
 */
export const MAX_PROPS = 16;
/** @provenance cap */
export const MAX_TYPE_CHARS = 60;
/** @provenance cap */
export const MAX_VALUES = 8;
/** @provenance cap */
export const MAX_DEFAULT_CHARS = 40;

/** The declared types of one module by name: an interface's or alias's object type, or an alias's other type. */
export type LocalTypes = ReadonlyMap<string, Node>;

export const clip = truncateWithin;

function literalValues(type: Node, types: LocalTypes, depth = 0): string[] {
  if (depth > 3) return [];
  if (type.type === "literal_type") {
    const text = type.text;
    return /^(['"])[\s\S]*\1$/.test(text) ? [text.slice(1, -1)] : [];
  }
  if (type.type === "union_type") {
    return type.namedChildren.flatMap((part) =>
      part ? literalValues(part, types, depth + 1) : []
    );
  }
  if (type.type === "parenthesized_type") {
    const inner = type.namedChildren.find((part) => part !== null);
    return inner ? literalValues(inner, types, depth + 1) : [];
  }
  if (type.type === "type_identifier") {
    const alias = types.get(type.text);
    return alias ? literalValues(alias, types, depth + 1) : [];
  }
  return [];
}

function membersOf(type: Node, types: LocalTypes, seen: Set<string>, depth = 0): Node[] {
  if (depth > 3) return [];
  switch (type.type) {
    case "object_type":
    case "interface_body":
      return type.namedChildren.filter((m): m is Node => m?.type === "property_signature");
    case "type_identifier": {
      if (seen.has(type.text)) return [];
      seen.add(type.text);
      const declared = types.get(type.text);
      return declared ? membersOf(declared, types, seen, depth + 1) : [];
    }
    case "intersection_type":
    case "parenthesized_type":
      return type.namedChildren.flatMap((part) =>
        part ? membersOf(part, types, seen, depth + 1) : []
      );
    default:
      return [];
  }
}

function propOf(member: Node, types: LocalTypes): ComponentProp | null {
  const key = member.childForFieldName("name");
  if (!key) return null;
  const name = key.type === "string" ? key.text.slice(1, -1) : key.text;
  const annotation = member.childForFieldName("type");
  const type = annotation?.namedChildren.find((part) => part !== null);
  const values = type ? literalValues(type, types).slice(0, MAX_VALUES) : [];
  return {
    name,
    ...(type ? { type: clip(type.text.replace(/\s+/g, " "), MAX_TYPE_CHARS) } : {}),
    required: !member.children.some((child) => child?.type === "?"),
    ...(values.length > 0 ? { values } : {})
  };
}

interface Destructured {
  name: string;
  default?: string;
}

function destructuredNames(pattern: Node): Destructured[] {
  if (pattern.type !== "object_pattern") return [];
  return pattern.namedChildren.flatMap((child): Destructured[] => {
    if (!child) return [];
    if (child.type === "shorthand_property_identifier_pattern") return [{ name: child.text }];
    if (child.type === "object_assignment_pattern") {
      const left = child.childForFieldName("left");
      const right = child.childForFieldName("right");
      return left
        ? [{ name: left.text, ...(right ? { default: clip(right.text, MAX_DEFAULT_CHARS) } : {}) }]
        : [];
    }
    if (child.type === "pair_pattern") {
      const key = child.childForFieldName("key");
      const value = child.childForFieldName("value");
      const fallback =
        value?.type === "assignment_pattern" ? value.childForFieldName("right") : null;
      return key
        ? [
            {
              name: key.text,
              ...(fallback ? { default: clip(fallback.text, MAX_DEFAULT_CHARS) } : {})
            }
          ]
        : [];
    }
    return [];
  });
}

/** The type nodes a props parameter or a wrapper call can name: the annotation, else the call's type arguments. */
function candidateTypes(fn: Node, wrapper: Node | null): Node[] {
  const param = fn.childForFieldName("parameters")?.namedChildren.find((p) => p !== null);
  const annotation = param?.childForFieldName("type")?.namedChildren.find((t) => t !== null);
  if (annotation) return [annotation];
  const args = wrapper?.childForFieldName("type_arguments");
  return (args?.namedChildren ?? []).filter((arg): arg is Node => arg !== null).reverse();
}

/** The props of a component function; `wrapper` is the call that wraps it (`forwardRef(…)`, `memo(…)`), if any. */
export function readProps(fn: Node, wrapper: Node | null, types: LocalTypes): ComponentProp[] {
  const param = fn.childForFieldName("parameters")?.namedChildren.find((p) => p !== null);
  const pattern = param?.childForFieldName("pattern") ?? param;
  const destructured = pattern ? destructuredNames(pattern) : [];
  let typed: ComponentProp[] = [];
  for (const type of candidateTypes(fn, wrapper)) {
    typed = membersOf(type, types, new Set()).flatMap((member) => {
      const prop = propOf(member, types);
      return prop ? [prop] : [];
    });
    if (typed.length > 0) break;
  }
  const merged = typed.map((prop) => {
    const found = destructured.find((entry) => entry.name === prop.name);
    return found?.default ? { ...prop, default: found.default } : prop;
  });
  for (const entry of destructured) {
    if (!merged.some((prop) => prop.name === entry.name)) {
      merged.push({
        name: entry.name,
        required: false,
        ...(entry.default ? { default: entry.default } : {})
      });
    }
  }
  return merged.slice(0, MAX_PROPS);
}
