import type { ComponentProp } from "../design-system-components.js";
import { asNode, nodesOf, type AstNode } from "./ast-node.js";
import { clip, MAX_DEFAULT_CHARS, MAX_PROPS, MAX_VALUES } from "./props.js";
import {
  keyName,
  literalValues,
  localTypes,
  slice,
  typedProps,
  typeText,
  type LocalTypes
} from "./ts-props.js";

/**
 * The props a Vue component takes, from what its scripts declare, mapped onto
 * the same `ComponentProp` a React component has: `defineProps<T>()` (an
 * inline type, or an interface / alias of the same file) with the defaults of
 * `withDefaults` or of a destructuring, `defineProps({ … })` and
 * `defineProps([…])`, and the `props` option of an Options API export. A
 * prop is required when its type has no `?` (runtime form: `required: true`)
 * and no default gives it a value; a union of string literals lists its
 * values. A type from another file gives no members.
 */

/** A script block's statements with the text they were parsed from. */
export interface VueScript {
  body: readonly AstNode[];
  source: string;
}

/** What a runtime constructor (`String`, `Number`) is as a type. */
const CONSTRUCTOR_TYPES: Readonly<Record<string, string>> = {
  String: "string",
  Number: "number",
  Boolean: "boolean",
  BigInt: "bigint",
  Symbol: "symbol",
  Array: "unknown[]",
  Object: "object"
};

const constructorType = (node: AstNode): string | null =>
  node.type === "Identifier" && typeof node.name === "string"
    ? (CONSTRUCTOR_TYPES[node.name] ?? node.name)
    : null;

const callName = (call: AstNode | null): string | null =>
  call?.type === "CallExpression" ? keyName(call.callee) : null;

const firstArgument = (call: AstNode): AstNode | null => nodesOf(call.arguments)[0] ?? null;

const typeArgument = (call: AstNode): AstNode | null => {
  const args = asNode(call.typeArguments) ?? asNode(call.typeParameters);
  return nodesOf(args?.params)[0] ?? null;
};

const propertiesOf = (object: AstNode | null): AstNode[] =>
  object?.type === "ObjectExpression"
    ? nodesOf(object.properties).filter((property) => property.type === "ObjectProperty")
    : [];

const field = (object: AstNode, name: string): AstNode | null =>
  asNode(propertiesOf(object).find((property) => keyName(property.key) === name)?.value);

/** The type a runtime declaration names: a constructor, a list of them, or `String as PropType<…>`. */
function runtimeType(
  node: AstNode | null,
  source: string,
  types: LocalTypes
): { type?: string; values: string[] } {
  if (!node) return { values: [] };
  if (node.type === "TSAsExpression") {
    const annotation = asNode(node.typeAnnotation);
    const args = asNode(annotation?.typeArguments) ?? asNode(annotation?.typeParameters);
    const inner = nodesOf(args?.params)[0];
    if (keyName(annotation?.typeName) === "PropType" && inner) {
      return { type: typeText(source, inner), values: literalValues(inner, types) };
    }
    return runtimeType(asNode(node.expression), source, types);
  }
  const listed = node.type === "ArrayExpression" ? nodesOf(node.elements) : [node];
  const names = listed.flatMap((element) => constructorType(element) ?? []);
  return { ...(names.length > 0 ? { type: [...new Set(names)].join(" | ") } : {}), values: [] };
}

function runtimeProp(
  name: string,
  value: AstNode | null,
  source: string,
  types: LocalTypes
): ComponentProp {
  const spec = value?.type === "ObjectExpression" ? value : null;
  const { type, values } = runtimeType(spec ? field(spec, "type") : value, source, types);
  const fallback = spec ? field(spec, "default") : null;
  const required = spec ? field(spec, "required")?.value === true : false;
  return {
    name,
    ...(type ? { type } : {}),
    required,
    ...(fallback ? { default: clip(slice(source, fallback), MAX_DEFAULT_CHARS) } : {}),
    ...(values.length > 0 ? { values: values.slice(0, MAX_VALUES) } : {})
  };
}

/** The props of a runtime declaration: `{ size: { type: String } }` or `["size", "label"]`. */
function runtimeProps(
  declaration: AstNode | null,
  source: string,
  types: LocalTypes
): ComponentProp[] {
  if (declaration?.type === "ArrayExpression") {
    return nodesOf(declaration.elements).flatMap((element) => {
      const name = keyName(element);
      return name ? [{ name, required: false }] : [];
    });
  }
  return propertiesOf(declaration).flatMap((property) => {
    const name = keyName(property.key);
    return name && property.computed !== true
      ? [runtimeProp(name, asNode(property.value), source, types)]
      : [];
  });
}

/** `defineProps(…)` itself, or the one `withDefaults(defineProps(…), {…})` wraps. */
function propsCall(init: AstNode | null): { call: AstNode; defaults: AstNode | null } | null {
  if (callName(init) === "defineProps" && init) return { call: init, defaults: null };
  const inner = init && callName(init) === "withDefaults" ? firstArgument(init) : null;
  if (!init || !inner || callName(inner) !== "defineProps") return null;
  return { call: inner, defaults: nodesOf(init.arguments)[1] ?? null };
}

/** Gives each named prop the default written for it (`withDefaults`' object, a destructuring's `= value`). */
function withDefaults(
  props: ComponentProp[],
  given: ReadonlyArray<{ name: string; value: AstNode }>,
  source: string
): ComponentProp[] {
  for (const { name, value } of given) {
    const text = clip(slice(source, value), MAX_DEFAULT_CHARS);
    const known = props.find((prop) => prop.name === name);
    if (known) Object.assign(known, { required: false, default: text });
    else props.push({ name, required: false, default: text });
  }
  return props;
}

function setupProps(script: VueScript): ComponentProp[] | null {
  const types = localTypes(script.body);
  for (const stmt of script.body) {
    const holders =
      stmt.type === "ExpressionStatement"
        ? [{ init: asNode(stmt.expression), id: null as AstNode | null }]
        : stmt.type === "VariableDeclaration"
          ? nodesOf(stmt.declarations).map((d) => ({ init: asNode(d.init), id: asNode(d.id) }))
          : [];
    for (const { init, id } of holders) {
      const found = propsCall(init);
      if (!found) continue;
      const type = typeArgument(found.call);
      const props = type
        ? typedProps(type, script.source, types)
        : runtimeProps(firstArgument(found.call), script.source, types);
      const defaults = propertiesOf(found.defaults).flatMap((property) => {
        const name = keyName(property.key);
        const value = asNode(property.value);
        return name && value ? [{ name, value }] : [];
      });
      const destructured =
        id?.type === "ObjectPattern"
          ? nodesOf(id.properties).flatMap((entry) => {
              const name = entry.type === "ObjectProperty" ? keyName(entry.key) : null;
              const value = asNode(entry.value);
              const right = value?.type === "AssignmentPattern" ? asNode(value.right) : null;
              return name && right ? [{ name, value: right }] : [];
            })
          : [];
      return withDefaults(props, [...defaults, ...destructured], script.source);
    }
  }
  return null;
}

/** The object an Options API script exports: `export default {…}` or `export default defineComponent({…})`. */
function exportedOptions(script: VueScript | null): AstNode | null {
  for (const stmt of script?.body ?? []) {
    if (stmt.type !== "ExportDefaultDeclaration") continue;
    const declaration = asNode(stmt.declaration);
    if (declaration?.type === "ObjectExpression") return declaration;
    if (declaration?.type === "CallExpression") return firstArgument(declaration);
  }
  return null;
}

/** The props of a component's scripts (`<script setup>` first, else the Options API's `props`). */
export function readVueProps(setup: VueScript | null, plain: VueScript | null): ComponentProp[] {
  const fromSetup = setup ? setupProps(setup) : null;
  if (fromSetup) return fromSetup.slice(0, MAX_PROPS);
  const options = exportedOptions(plain);
  const declared = options ? field(options, "props") : null;
  return plain
    ? runtimeProps(declared, plain.source, localTypes(plain.body)).slice(0, MAX_PROPS)
    : [];
}

/** The name `defineOptions({ name })` or the `name` option spells; null when neither does. */
export function declaredName(setup: VueScript | null, plain: VueScript | null): string | null {
  const options = [
    ...(setup?.body ?? []).flatMap((stmt) => {
      const call = stmt.type === "ExpressionStatement" ? asNode(stmt.expression) : null;
      return callName(call) === "defineOptions" && call ? [firstArgument(call)] : [];
    }),
    exportedOptions(plain)
  ];
  for (const object of options) {
    const name = object ? field(object, "name") : null;
    if (typeof name?.value === "string") return name.value;
  }
  return null;
}
