/**
 * Structural queries over TypeScript source for the inventory tests. A rule
 * such as "no module imports X" or "only Y calls Z" is matched on the syntax
 * tree here, so comments, string contents and formatting cannot satisfy or
 * evade it. Every function takes a `ts.SourceFile` from `parseSource`.
 */

import ts from "typescript";

/** Parse `text` (with parent links) as TS, or TSX when `fileName` ends in `.tsx`. */
export function parseSource(text, fileName = "source.ts") {
  const kind = fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  return ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, kind);
}

/** Every node of the tree in source order, depth-first. */
export function allNodes(sf) {
  const nodes = [];
  const visit = (node) => {
    nodes.push(node);
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return nodes;
}

/** 1-based line of a node's first token. */
export function lineOf(sf, node) {
  return sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
}

/** Module paths of inline type imports (`import("./x.js").T`), which load nothing at run time. */
export function inlineTypeImportSpecifiers(sf) {
  const found = [];
  for (const node of allNodes(sf)) {
    if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteralLike(node.argument.literal)
    ) {
      found.push({ specifier: node.argument.literal.text, line: lineOf(sf, node) });
    }
  }
  return found;
}

/**
 * Module specifiers the file loads: `import`/`export … from`, `import("x")`,
 * `require("x")`, `import x = require("x")`. `typeOnly` is true for
 * `import type` / `export type` declarations; `deferred` for `import("x")` and
 * `require("x")`, which load when called rather than when the file is evaluated.
 */
export function importSpecifiers(sf) {
  const found = [];
  for (const node of allNodes(sf)) {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteralLike(node.moduleSpecifier)
    ) {
      const clause = ts.isImportDeclaration(node) ? node.importClause : node;
      found.push({
        specifier: node.moduleSpecifier.text,
        typeOnly: Boolean(clause && clause.isTypeOnly),
        deferred: false,
        line: lineOf(sf, node)
      });
    } else if (
      ts.isCallExpression(node) &&
      node.arguments.length > 0 &&
      ts.isStringLiteralLike(node.arguments[0]) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === "require"))
    ) {
      found.push({
        specifier: node.arguments[0].text,
        typeOnly: false,
        deferred: true,
        line: lineOf(sf, node)
      });
    } else if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference) &&
      ts.isStringLiteralLike(node.moduleReference.expression)
    ) {
      found.push({
        specifier: node.moduleReference.expression.text,
        typeOnly: node.isTypeOnly,
        deferred: false,
        line: lineOf(sf, node)
      });
    }
  }
  return found;
}

/** `object.name` / `object?.name` reads, as `{ name, line, node }`. */
export function propertyAccesses(sf, objectName) {
  return allNodes(sf)
    .filter(
      (node) =>
        ts.isPropertyAccessExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === objectName
    )
    .map((node) => ({ name: node.name.text, line: lineOf(sf, node), node }));
}

/** Last identifier of a callee: `a.b.c(...)` → `c`, `f(...)` → `f`, otherwise undefined. */
export function calleeName(call) {
  const callee = call.expression;
  if (ts.isIdentifier(callee)) return callee.text;
  if (ts.isPropertyAccessExpression(callee)) return callee.name.text;
  return undefined;
}

/** Calls (optionally only those whose callee name is `name`) as `{ name, line, node }`. */
export function calls(sf, name) {
  return allNodes(sf)
    .filter(ts.isCallExpression)
    .map((node) => ({ name: calleeName(node), line: lineOf(sf, node), node }))
    .filter((call) => name === undefined || call.name === name);
}

/** `new Name(...)` expressions. */
export function newExpressions(sf, name) {
  return allNodes(sf)
    .filter(
      (node) =>
        ts.isNewExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === name
    )
    .map((node) => ({ line: lineOf(sf, node), node }));
}

/** Types `x as T` / `<T>x` assert to, as source text. */
export function typeAssertions(sf) {
  return allNodes(sf)
    .filter((node) => ts.isAsExpression(node) || ts.isTypeAssertionExpression(node))
    .map((node) => ({ type: node.type.getText(sf), line: lineOf(sf, node), node }));
}

/**
 * Text of every string literal, no-substitution template and template chunk in
 * code. Comments never appear here.
 */
export function stringLiterals(sf) {
  const found = [];
  for (const node of allNodes(sf)) {
    if (
      ts.isStringLiteralLike(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    ) {
      found.push({ text: node.text, line: lineOf(sf, node), node });
    }
  }
  return found;
}

/** Name of a property key (`a:`, `"a":`), else undefined. */
export function propertyKeyName(name) {
  if (ts.isIdentifier(name) || ts.isStringLiteralLike(name)) return name.text;
  return undefined;
}

/** `{ key: <initializer> }` assignments, optionally only for `key`. */
export function propertyAssignments(sf, key) {
  return allNodes(sf)
    .filter(ts.isPropertyAssignment)
    .map((node) => ({
      key: propertyKeyName(node.name),
      value: node.initializer,
      line: lineOf(sf, node),
      node
    }))
    .filter((entry) => key === undefined || entry.key === key);
}

/** The initializer of a top-level `const name = …` (unwrapping `as`/`satisfies`/parens), if present. */
export function topLevelConst(sf, name) {
  for (const statement of sf.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (
        ts.isIdentifier(declaration.name) &&
        declaration.name.text === name &&
        declaration.initializer
      ) {
        let init = declaration.initializer;
        while (
          ts.isAsExpression(init) ||
          ts.isSatisfiesExpression(init) ||
          ts.isParenthesizedExpression(init) ||
          ts.isNonNullExpression(init)
        ) {
          init = init.expression;
        }
        return init;
      }
    }
  }
  return undefined;
}

/** String members of `type Name = "a" | "b" | …`. */
export function stringUnionMembers(sf, name) {
  for (const statement of sf.statements) {
    if (!ts.isTypeAliasDeclaration(statement) || statement.name.text !== name) continue;
    const members = [];
    const collect = (type) => {
      if (ts.isUnionTypeNode(type)) type.types.forEach(collect);
      else if (ts.isLiteralTypeNode(type) && ts.isStringLiteralLike(type.literal)) {
        members.push(type.literal.text);
      }
    };
    collect(statement.type);
    return members;
  }
  return [];
}
