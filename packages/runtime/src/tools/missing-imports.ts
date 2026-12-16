/**
 * Names an ES module uses without importing them although another module of the
 * project exports them — a ReferenceError the moment the line runs.
 *
 * Both halves are read, not guessed: the parse says which names are free (a
 * method, a parameter or a member is not), the project's exports say that a
 * free one was meant to be imported. A name nothing in the project exports is
 * left alone, since a host or a script tag may provide it.
 */
import path from "node:path";
import type { Node } from "web-tree-sitter";

import { loadRequiredLanguageParsers } from "../symbols/language-parser.js";

export interface FreeName {
  name: string;
  line: number;
}

/** TypeScript files have their compiler for this. */
const PLAIN_MODULE_FILE = /\.m?js$/i;

/** Parent type → the fields of it that bind names. */
const BINDING_FIELDS: Readonly<Record<string, readonly string[]>> = {
  variable_declarator: ["name"],
  function_declaration: ["name"],
  generator_function_declaration: ["name"],
  function_expression: ["name"],
  function: ["name"],
  generator_function: ["name"],
  class_declaration: ["name"],
  class: ["name"],
  arrow_function: ["parameter"],
  catch_clause: ["parameter"],
  for_in_statement: ["left"],
  import_specifier: ["name", "alias"]
};
/** Nodes whose every identifier child is a binding. */
const BINDING_PARENTS = new Set(["formal_parameters", "import_clause", "namespace_import"]);
/** Patterns a binding may be spelled as; the names sit inside. */
const PATTERNS = new Set([
  "array_pattern",
  "object_pattern",
  "rest_pattern",
  "pair_pattern",
  "assignment_pattern",
  "object_assignment_pattern"
]);

/** Adds the names a binding target introduces; a default value is an expression, not a name. */
function bindPattern(target: Node | null, bound: Set<string>): void {
  if (!target) return;
  if (target.type === "identifier" || target.type === "shorthand_property_identifier_pattern") {
    bound.add(target.text);
    return;
  }
  if (!PATTERNS.has(target.type)) return;
  const inner =
    target.childForFieldName("left") ?? (target.childForFieldName("value") as Node | null);
  if (inner) return bindPattern(inner, bound);
  for (const child of target.namedChildren) bindPattern(child, bound);
}

/**
 * The capitalized names (types, constants, namespaces) a module uses and
 * nowhere binds, each at its first use. Binding is judged per file, not per
 * scope, so shadowing can hide a finding but never invent one. Empty for a
 * script without import or export.
 */
export async function freeCapitalizedNames(content: string, relPath: string): Promise<FreeName[]> {
  if (!PLAIN_MODULE_FILE.test(relPath)) return [];
  const parsers = await loadRequiredLanguageParsers([relPath]);
  const entry = parsers[path.extname(relPath).toLowerCase().slice(1)];
  const tree = entry?.parser.parse(content);
  if (!tree) return [];
  try {
    const isModule = tree.rootNode.namedChildren.some(
      (node) => node?.type === "import_statement" || node?.type === "export_statement"
    );
    if (!isModule) return [];
    const bound = new Set<string>();
    const used = new Map<string, number>();
    const pending: Node[] = [tree.rootNode];
    for (let node = pending.pop(); node; node = pending.pop()) {
      for (const field of BINDING_FIELDS[node.type] ?? []) {
        bindPattern(node.childForFieldName(field), bound);
      }
      if (BINDING_PARENTS.has(node.type)) {
        for (const child of node.namedChildren) bindPattern(child, bound);
      }
      if (node.type === "identifier" || node.type === "shorthand_property_identifier") {
        const name = node.text;
        const line = node.startPosition.row + 1;
        if (/^\p{Lu}/u.test(name) && line < (used.get(name) ?? Number.POSITIVE_INFINITY)) {
          used.set(name, line);
        }
      }
      for (const child of node.namedChildren) if (child) pending.push(child);
    }
    return [...used]
      .filter(([name]) => !bound.has(name) && !(name in globalThis))
      .map(([name, line]) => ({ name, line }))
      .sort((a, b) => a.line - b.line);
  } finally {
    tree.delete();
  }
}
