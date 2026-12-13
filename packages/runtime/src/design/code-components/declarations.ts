import type { ComponentProp } from "../design-system-components.js";

/**
 * `bundle.d.ts`: the types of what `bundle.js` assigns to `window.<Namespace>`.
 * Each component's props are the ones its source declares (`props.ts`); a type
 * is written out only when it needs nothing from another module — primitives,
 * literal unions, lists and objects of those — and is `unknown` otherwise, with
 * the source's own spelling in a comment. Nothing is inferred.
 */

/** Types a declaration file can name without importing anything. */
const SELF_CONTAINED = new Set([
  "string",
  "number",
  "boolean",
  "bigint",
  "symbol",
  "null",
  "undefined",
  "unknown",
  "never",
  "void",
  "object",
  "true",
  "false",
  "Array",
  "ReadonlyArray",
  "Record",
  "Date"
]);

const QUOTED = /(["'])(?:\\.|(?!\1).)*\1/g;
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

const key = (name: string): string => (IDENTIFIER.test(name) ? name : JSON.stringify(name));
const comment = (text: string): string => text.replace(/\*\//g, "* /").replace(/\s+/g, " ");

/** The type a prop is declared with: its text when self-contained, else `unknown` (with the text in a comment). */
function typeOf(prop: ComponentProp): { text: string; written?: string } {
  const written = prop.type?.trim();
  if (!written || written.endsWith("…"))
    return { text: "unknown", ...(written ? { written } : {}) };
  const bare = written.replace(QUOTED, "");
  const onlyLiterals = bare.replace(/undefined|null|[|\s()]/g, "") === "";
  if (prop.values && prop.values.length > 0 && onlyLiterals) {
    return { text: prop.values.map((value) => JSON.stringify(value)).join(" | ") };
  }
  const names = bare.match(/[A-Za-z_$][\w$]*/g) ?? [];
  if (names.every((name) => SELF_CONTAINED.has(name)) && !bare.includes("`")) {
    return { text: written };
  }
  return { text: "unknown", written };
}

function member(prop: ComponentProp): string {
  const { text, written } = typeOf(prop);
  const notes = [
    ...(prop.default ? [`default ${comment(prop.default)}`] : []),
    ...(written ? [`declared as ${comment(written)}`] : [])
  ];
  return `${notes.length > 0 ? `  /** ${notes.join("; ")} */\n` : ""}  ${key(prop.name)}${prop.required ? "" : "?"}: ${text};`;
}

export interface DeclaredComponent {
  /** The export name on `window.<Namespace>`. */
  key: string;
  props: readonly ComponentProp[];
}

/** The declaration file of a bundle holding `components` under `window.<namespace>`. */
export function bundleDeclarations(
  namespace: string,
  components: readonly DeclaredComponent[]
): string {
  const taken = new Set<string>();
  const named = components.map((component) => {
    let name = `${component.key.replace(/[^\w$]/g, "_")}Props`;
    for (let n = 2; taken.has(name); n += 1)
      name = `${component.key.replace(/[^\w$]/g, "_")}Props${n}`;
    taken.add(name);
    return { ...component, name };
  });
  const props = named.map(({ name, props: list }) =>
    list.length === 0
      ? `interface ${name} {}`
      : `interface ${name} {\n${list.map(member).join("\n")}\n}`
  );
  const members = named.map(({ key: id, name }) => `  ${key(id)}: (props: ${name}) => unknown;`);
  return [
    `// The components of bundle.js and the props their source declares.`,
    `// A type the source takes from another module is unknown here.`,
    "",
    ...props.flatMap((block) => [block, ""]),
    `interface ${namespace}Components {`,
    ...members,
    `}`,
    "",
    `interface ${namespace}Api extends ${namespace}Components {`,
    `  components: ${namespace}Components;`,
    `  /** Renders one component into an element; the result says whether it rendered. */`,
    `  mount<K extends keyof ${namespace}Components>(`,
    `    element: Element,`,
    `    name: K,`,
    `    props?: Parameters<${namespace}Components[K]>[0]`,
    `  ): { ok: true } | { ok: false; error: string };`,
    `}`,
    "",
    `declare const ${namespace}: ${namespace}Api;`,
    `interface Window {`,
    `  ${namespace}: ${namespace}Api;`,
    `}`,
    ""
  ].join("\n");
}
