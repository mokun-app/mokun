import path from "node:path";

import type { Node } from "web-tree-sitter";

import { loadRequiredLanguageParsers } from "../../symbols/language-parser.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import type { ComponentProp } from "../design-system-components.js";
import { JSX_KINDS, readJsx, type JsxNode, type JsxScope } from "./jsx.js";
import { readProps, type LocalTypes } from "./props.js";

/**
 * What one module of a React codebase declares: the components it defines
 * (a capitalized function, arrow function or wrapper call such as
 * `forwardRef(…)` / `memo(…)` whose body writes JSX), under which export names
 * they leave the module, what the module re-exports from others and which
 * files it imports. Read with the same tree-sitter grammars the symbol index
 * uses; the module is never run.
 */

export interface ParsedComponent {
  name: string;
  /** How the module exports it: its export names (`default` among them), empty when it stays local. */
  exportedAs: string[];
  props: ComponentProp[];
  /** The markup of its function, as plain data. */
  markup: JsxNode[];
}

export interface ParsedModule {
  components: ParsedComponent[];
  /** `export { a as b } from "x"` and `export * from "x"` (`names` null). */
  reexports: Array<{
    from: string;
    names: Array<{ imported: string; exported: string }> | null;
  }>;
  /** Every module specifier the file imports or re-exports. */
  imports: string[];
}

const FUNCTION_KINDS = new Set(["arrow_function", "function_expression", "function_declaration"]);

const nameOf = (node: Node): string | undefined => node.childForFieldName("name")?.text;

/** The function a declaration's value is, looking through wrapper calls; the outermost wrapper is returned too. */
function functionOf(value: Node | null): { fn: Node; wrapper: Node | null } | null {
  let wrapper: Node | null = null;
  let current: Node | null = value;
  for (let depth = 0; current && depth < 4; depth += 1) {
    if (FUNCTION_KINDS.has(current.type)) return { fn: current, wrapper };
    if (current.type === "as_expression" || current.type === "parenthesized_expression") {
      current = current.namedChildren.find((child) => child !== null) ?? null;
      continue;
    }
    if (current.type !== "call_expression") return null;
    wrapper ??= current;
    const args: Array<Node | null> = current.childForFieldName("arguments")?.namedChildren ?? [];
    current =
      args.find(
        (arg) => arg !== null && (FUNCTION_KINDS.has(arg.type) || arg.type === "call_expression")
      ) ?? null;
  }
  return null;
}

const hasJsx = (fn: Node): boolean => fn.descendantsOfType([...JSX_KINDS]).length > 0;

const isComponentName = (name: string): boolean => /^[A-Z]/.test(name);

interface Declarations {
  functions: Map<string, { fn: Node; wrapper: Node | null }>;
  types: Map<string, Node>;
  strings: Map<string, string>;
}

const stringArgument = (call: Node): string | undefined => {
  const first = call.childForFieldName("arguments")?.namedChildren.find((arg) => arg !== null);
  return first?.type === "string" ? first.text.slice(1, -1) : undefined;
};

function declare(node: Node, into: Declarations): void {
  if (node.type === "function_declaration") {
    const name = nameOf(node);
    if (name) into.functions.set(name, { fn: node, wrapper: null });
  } else if (node.type === "lexical_declaration" || node.type === "variable_declaration") {
    for (const declarator of node.namedChildren) {
      if (declarator?.type !== "variable_declarator") continue;
      const name = nameOf(declarator);
      const value = declarator.childForFieldName("value");
      if (!name || !value) continue;
      const found = functionOf(value);
      if (found) into.functions.set(name, found);
      else if (value.type === "string") into.strings.set(name, value.text.slice(1, -1));
      else if (value.type === "call_expression") {
        const base = stringArgument(value);
        if (base) into.strings.set(name, base);
      }
    }
  } else if (node.type === "interface_declaration") {
    const name = nameOf(node);
    const body = node.childForFieldName("body");
    if (name && body) into.types.set(name, body);
  } else if (node.type === "type_alias_declaration") {
    const name = nameOf(node);
    const value = node.childForFieldName("value");
    if (name && value) into.types.set(name, value);
  }
}

interface Exports {
  /** Local name → export names. */
  local: Map<string, string[]>;
  reexports: ParsedModule["reexports"];
  /** The default export is an inline function / wrapper with this node. */
  inlineDefault: { fn: Node; wrapper: Node | null } | null;
}

function exportClause(clause: Node, source: string | undefined, into: Exports): void {
  const names: Array<{ imported: string; exported: string }> = [];
  for (const specifier of clause.namedChildren) {
    if (specifier?.type !== "export_specifier") continue;
    const imported = specifier.childForFieldName("name")?.text;
    const exported = specifier.childForFieldName("alias")?.text ?? imported;
    if (!imported || !exported) continue;
    names.push({ imported, exported });
    if (!source) into.local.set(imported, [...(into.local.get(imported) ?? []), exported]);
  }
  if (source) into.reexports.push({ from: source, names });
}

function exportStatement(node: Node, into: Exports, declarations: Declarations): void {
  const source = node
    .childForFieldName("source")
    ?.namedChildren.find((c) => c?.type === "string_fragment")?.text;
  const clause = node.namedChildren.find((child) => child?.type === "export_clause");
  if (clause) return exportClause(clause, source, into);
  if (source) {
    into.reexports.push({ from: source, names: null });
    return;
  }
  const isDefault = node.children.some((child) => child?.type === "default");
  const declaration = node.childForFieldName("declaration");
  if (declaration) {
    declare(declaration, declarations);
    const names =
      declaration.type === "lexical_declaration"
        ? declaration.namedChildren.flatMap((d) =>
            d?.type === "variable_declarator" ? [nameOf(d) ?? ""] : []
          )
        : [nameOf(declaration) ?? ""];
    for (const name of names.filter(Boolean)) {
      into.local.set(name, [...(into.local.get(name) ?? []), isDefault ? "default" : name]);
    }
    return;
  }
  const value = node.childForFieldName("value");
  if (!isDefault || !value) return;
  if (value.type === "identifier") {
    into.local.set(value.text, [...(into.local.get(value.text) ?? []), "default"]);
  } else {
    into.inlineDefault = functionOf(value);
  }
}

function importSource(node: Node): string | undefined {
  return node.childForFieldName("source")?.namedChildren.find((c) => c?.type === "string_fragment")
    ?.text;
}

/** Local name → what it imports: `import X from "./a"` holds `default` of `./a`, `import { Y as X } from "./a"` its `Y`. */
function importBindings(node: Node, into: Map<string, { from: string; imported: string }>): void {
  const from = importSource(node);
  const clause = node.namedChildren.find((child) => child?.type === "import_clause");
  if (!from || !clause) return;
  for (const child of clause.namedChildren) {
    if (child?.type === "identifier") into.set(child.text, { from, imported: "default" });
    if (child?.type !== "named_imports") continue;
    for (const specifier of child.namedChildren) {
      if (specifier?.type !== "import_specifier") continue;
      const imported = specifier.childForFieldName("name")?.text;
      const local = specifier.childForFieldName("alias")?.text ?? imported;
      if (imported && local) into.set(local, { from, imported });
    }
  }
}

function build(
  name: string,
  found: { fn: Node; wrapper: Node | null },
  exportedAs: string[],
  declarations: Declarations,
  scope: JsxScope
): ParsedComponent {
  return {
    name,
    exportedAs,
    props: readProps(found.fn, found.wrapper, declarations.types as LocalTypes),
    markup: readJsx(found.fn, scope)
  };
}

function walk(root: Node, fileStem: string): ParsedModule {
  const declarations: Declarations = { functions: new Map(), types: new Map(), strings: new Map() };
  const exports: Exports = { local: new Map(), reexports: [], inlineDefault: null };
  const imports: string[] = [];
  const bindings = new Map<string, { from: string; imported: string }>();
  for (const node of root.namedChildren) {
    if (!node) continue;
    if (node.type === "import_statement") {
      const source = importSource(node);
      if (source) imports.push(source);
      importBindings(node, bindings);
    } else if (node.type === "export_statement") {
      exportStatement(node, exports, declarations);
      const source = importSource(node);
      if (source) imports.push(source);
    } else {
      declare(node, declarations);
    }
  }
  // `import X from "./X"; export { X }` exposes X as `export { default as X } from "./X"` does.
  for (const [local, exportedAs] of exports.local) {
    const binding = bindings.get(local);
    if (!binding) continue;
    const names = exportedAs.map((exported) => ({ imported: binding.imported, exported }));
    exports.reexports.push({ from: binding.from, names });
  }
  const scope: JsxScope = { strings: declarations.strings };
  const components: ParsedComponent[] = [];
  for (const [name, found] of declarations.functions) {
    if (!isComponentName(name) || !hasJsx(found.fn)) continue;
    components.push(build(name, found, exports.local.get(name) ?? [], declarations, scope));
  }
  if (exports.inlineDefault && hasJsx(exports.inlineDefault.fn)) {
    const named = nameOf(exports.inlineDefault.fn);
    const display = named && isComponentName(named) ? named : fileStem;
    components.push(build(display, exports.inlineDefault, ["default"], declarations, scope));
  }
  return { components, reexports: exports.reexports, imports };
}

/** What the source of a module declares; null when its grammar is not available or the parse fails. */
export async function parseModule(file: string, source: string): Promise<ParsedModule | null> {
  let tree: { rootNode: Node; delete(): void } | null = null;
  try {
    const ext = path.extname(file).toLowerCase().slice(1);
    const parsers = await loadRequiredLanguageParsers([file]);
    const parser = parsers[ext]?.parser;
    if (!parser) return null;
    tree = parser.parse(source);
    if (!tree) return null;
    const stem = path.basename(file, path.extname(file));
    return walk(tree.rootNode, stem);
  } catch (error) {
    noteSuppressedError("design-code-components.parse", error, "best-effort");
    return null;
  } finally {
    tree?.delete();
  }
}
