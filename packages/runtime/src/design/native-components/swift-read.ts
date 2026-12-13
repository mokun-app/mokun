import path from "node:path";

import type { Node } from "web-tree-sitter";

import { loadRequiredLanguageParsers } from "../../symbols/language-parser.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { statementsOf, toExpr, type Expr } from "./swift-expr.js";

/**
 * What one Swift module declares for the native importer, read with the
 * tree-sitter grammar the symbol index uses and kept as plain data: static
 * members of types and extensions (the token candidates), enums, the structs
 * that conform to `View` with their stored properties and `body`, and the
 * `#Preview` bodies. The module is never compiled or run.
 */

export interface StaticMember {
  /** Dotted path of the declaring types (`Theme.Space`). */
  owner: string;
  /** True when the owner is an `extension` of a type declared elsewhere. */
  extension: boolean;
  name: string;
  /** The declared type as written. */
  type?: string;
  value: Expr;
}

export interface SwiftProp {
  name: string;
  type?: string;
  required: boolean;
  /** The default as written. */
  fallback?: Expr;
}

export interface ViewDecl {
  name: string;
  isPublic: boolean;
  props: SwiftProp[];
  /** The statements of `body`. */
  body: Expr[];
  /** Other computed properties of the struct, by name (view helpers `body` refers to). */
  helpers: Map<string, Expr[]>;
}

export interface SwiftModule {
  statics: StaticMember[];
  enums: Map<string, string[]>;
  views: ViewDecl[];
  /** The statements of each `#Preview` / `previews` body. */
  previews: Expr[][];
}

const named = (node: Node): Node[] => node.namedChildren.filter((child): child is Node => !!child);

interface Modifiers {
  words: Set<string>;
  attributes: Set<string>;
}

function modifiersOf(node: Node): Modifiers {
  const out: Modifiers = { words: new Set(), attributes: new Set() };
  const list = named(node).find((child) => child.type === "modifiers");
  for (const modifier of list ? named(list) : []) {
    if (modifier.type === "attribute")
      out.attributes.add(modifier.text.replace(/^@/, "").split("(")[0]!);
    else out.words.add(modifier.text);
  }
  return out;
}

const typeNameOf = (node: Node | null): string | undefined =>
  node?.type === "user_type"
    ? named(node).find((c) => c.type === "type_identifier")?.text
    : node?.text;

function inheritsView(node: Node): boolean {
  return named(node)
    .filter((child) => child.type === "inheritance_specifier")
    .some((spec) => typeNameOf(spec.childForFieldName("inherits_from")) === "View");
}

function propertyName(node: Node): string | undefined {
  return node.childForFieldName("name")?.childForFieldName("bound_identifier")?.text;
}

function propertyType(node: Node): string | undefined {
  return node.namedChildren
    .find((child) => child?.type === "type_annotation")
    ?.childForFieldName("name")?.text;
}

function readProp(node: Node, mods: Modifiers): SwiftProp | null {
  const name = propertyName(node);
  const type = propertyType(node);
  const value = node.childForFieldName("value");
  const isLet = node.namedChildren.some(
    (child) => child?.type === "value_binding_pattern" && child.text.startsWith("let")
  );
  if (!name || mods.words.has("private") || mods.words.has("fileprivate")) return null;
  for (const attribute of mods.attributes) if (attribute !== "Binding") return null;
  if (isLet && value) return null;
  return {
    name,
    ...(type ? { type } : {}),
    required: !value && !(type ?? "").endsWith("?"),
    ...(value ? { fallback: toExpr(value) } : {})
  };
}

interface Scope {
  mod: SwiftModule;
  /** Struct being read as a view, when it conforms to `View`. */
  view: ViewDecl | null;
}

function readMember(node: Node, owner: string, extension: boolean, scope: Scope): void {
  const name = propertyName(node);
  const mods = modifiersOf(node);
  const computed = node.childForFieldName("computed_value");
  const value = node.childForFieldName("value");
  if (!name) return;
  if (mods.words.has("static") || mods.words.has("class")) {
    if (computed && name === "previews") scope.mod.previews.push(statementsOf(computed));
    else if (value && !computed) {
      const type = propertyType(node);
      scope.mod.statics.push({
        owner,
        extension,
        name,
        ...(type ? { type } : {}),
        value: toExpr(value)
      });
    }
    return;
  }
  const view = scope.view;
  if (!view) return;
  if (computed) {
    if (name === "body") view.body = statementsOf(computed);
    else view.helpers.set(name, statementsOf(computed));
    return;
  }
  const prop = readProp(node, mods);
  if (prop) view.props.push(prop);
}

function readType(node: Node, ownerPath: string, mod: SwiftModule): void {
  const kind = node.childForFieldName("declaration_kind")?.text;
  const nameNode = node.childForFieldName("name");
  const name = typeNameOf(nameNode);
  const body = node.childForFieldName("body");
  if (!kind || !name || !body) return;
  const owner = ownerPath ? `${ownerPath}.${name}` : name;
  const extension = kind === "extension";
  const mods = modifiersOf(node);
  const isView = kind === "struct" && inheritsView(node);
  const view: ViewDecl | null = isView
    ? {
        name,
        isPublic: mods.words.has("public") || mods.words.has("open"),
        props: [],
        body: [],
        helpers: new Map()
      }
    : null;
  const scope: Scope = { mod, view };
  for (const member of named(body)) {
    if (member.type === "property_declaration") readMember(member, owner, extension, scope);
    else if (member.type === "class_declaration") readType(member, owner, mod);
    else if (member.type === "enum_entry") {
      const cases = mod.enums.get(owner) ?? [];
      for (let at = 0; at < member.childCount; at += 1) {
        if (member.fieldNameForChild(at) === "name") cases.push(member.child(at)!.text);
      }
      mod.enums.set(owner, cases);
    }
  }
  if (view && view.body.length > 0) mod.views.push(view);
}

const lambdaOf = (node: Node): Node | undefined =>
  node.type === "lambda_literal"
    ? node
    : named(node)
        .filter((child) => child.type === "call_suffix")
        .flatMap((suffix) => named(suffix))
        .find((child) => child.type === "lambda_literal");

/** The `#Preview` closures of a file: the grammar reads the macro as an error node followed by its closure. */
function readPreviews(root: Node, mod: SwiftModule): void {
  const top = named(root);
  for (const [at, node] of top.entries()) {
    if (node.type !== "ERROR" || !node.text.startsWith("#Preview")) continue;
    const lambda = top[at + 1] ? lambdaOf(top[at + 1]!) : undefined;
    if (lambda) mod.previews.push(statementsOf(lambda));
  }
}

/** What the source of a Swift module declares; null when its grammar is not available or the parse fails. */
export async function readSwiftModule(file: string, source: string): Promise<SwiftModule | null> {
  let tree: { rootNode: Node; delete(): void } | null = null;
  try {
    const parsers = await loadRequiredLanguageParsers([file]);
    const parser = parsers[path.extname(file).toLowerCase().slice(1)]?.parser;
    if (!parser) return null;
    tree = parser.parse(source);
    if (!tree) return null;
    const mod: SwiftModule = { statics: [], enums: new Map(), views: [], previews: [] };
    for (const node of named(tree.rootNode)) {
      if (node.type === "class_declaration") readType(node, "", mod);
    }
    readPreviews(tree.rootNode, mod);
    return mod;
  } catch (error) {
    noteSuppressedError("design-native-components.swift-read", error, "best-effort");
    return null;
  } finally {
    tree?.delete();
  }
}
