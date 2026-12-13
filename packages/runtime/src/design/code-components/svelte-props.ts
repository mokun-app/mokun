import type { ComponentProp } from "../design-system-components.js";
import { asNode, nodesOf, type AstNode } from "./ast-node.js";
import { clip, MAX_DEFAULT_CHARS, MAX_PROPS, MAX_VALUES } from "./props.js";
import {
  annotationOf,
  keyName,
  literalValues,
  localTypes,
  slice,
  typedProps,
  typeText,
  type LocalTypes
} from "./ts-props.js";

/**
 * The props a Svelte component takes, from what its script declares, mapped
 * onto the same `ComponentProp` a React component has: Svelte 5's
 * `let { a, b = 1 }: Props = $props()` (the members of an inline type, or of an
 * interface / alias of the same file) and Svelte 4's `export let a = 1`. A
 * prop is required when its type has no `?` and no default gives it a value;
 * a member whose type is a union of string literals lists its values. Types
 * from other files are not followed.
 */

/** The type a `$props()` declaration is read against: the pattern's annotation, else the call's type argument. */
function propsType(declarator: AstNode, call: AstNode): AstNode | null {
  const pattern = asNode(declarator.id);
  const direct = pattern ? annotationOf(pattern) : null;
  if (direct) return direct;
  const args = asNode(call.typeArguments) ?? asNode(call.typeParameters);
  return nodesOf(args?.params)[0] ?? null;
}

function runesProps(body: readonly AstNode[], source: string, types: LocalTypes): ComponentProp[] {
  for (const stmt of body) {
    for (const declarator of stmt.type === "VariableDeclaration"
      ? nodesOf(stmt.declarations)
      : []) {
      const call = asNode(declarator.init);
      const pattern = asNode(declarator.id);
      if (call?.type !== "CallExpression" || keyName(call.callee) !== "$props" || !pattern)
        continue;
      const props = typedProps(propsType(declarator, call), source, types);
      for (const entry of pattern.type === "ObjectPattern" ? nodesOf(pattern.properties) : []) {
        const name = entry.type === "Property" ? keyName(entry.key) : null;
        if (!name) continue;
        const value = asNode(entry.value);
        const fallback = value?.type === "AssignmentPattern" ? asNode(value.right) : null;
        const defaultText = fallback ? clip(slice(source, fallback), MAX_DEFAULT_CHARS) : undefined;
        const known = props.find((prop) => prop.name === name);
        if (known) {
          if (defaultText) Object.assign(known, { required: false, default: defaultText });
        } else {
          props.push({ name, required: false, ...(defaultText ? { default: defaultText } : {}) });
        }
      }
      return props;
    }
  }
  return [];
}

function legacyProps(body: readonly AstNode[], source: string, types: LocalTypes): ComponentProp[] {
  return body.flatMap((stmt) => {
    const declaration = stmt.type === "ExportNamedDeclaration" ? asNode(stmt.declaration) : null;
    if (declaration?.type !== "VariableDeclaration") return [];
    return nodesOf(declaration.declarations).flatMap((declarator): ComponentProp[] => {
      const id = asNode(declarator.id);
      const name = id?.type === "Identifier" ? keyName(id) : null;
      if (!id || !name) return [];
      const type = annotationOf(id);
      const init = asNode(declarator.init);
      const values = literalValues(type, types).slice(0, MAX_VALUES);
      return [
        {
          name,
          ...(type ? { type: typeText(source, type) } : {}),
          required: init === null,
          ...(init ? { default: clip(slice(source, init), MAX_DEFAULT_CHARS) } : {}),
          ...(values.length > 0 ? { values } : {})
        }
      ];
    });
  });
}

/** The props of a parsed component's instance script (`body` of `ast.instance.content`). */
export function readSvelteProps(body: readonly AstNode[], source: string): ComponentProp[] {
  const types = localTypes(body);
  const runes = runesProps(body, source, types);
  return (runes.length > 0 ? runes : legacyProps(body, source, types)).slice(0, MAX_PROPS);
}
