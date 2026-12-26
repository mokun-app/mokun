/**
 * Where a build script loads a package's TypeScript source without
 * `loadRuntimeSource` (`scripts/lib/runtime-source.mjs`). Plain Node type stripping does not map
 * a source's `.js` specifiers onto its `.ts` siblings, so such an import breaks when the module
 * behind it gains one. Matched on the syntax tree; `package-boundary.inventory.test.ts` is the gate.
 */

import path from "node:path";
import ts from "typescript";

import { allNodes, lineOf } from "./source-ast.mjs";

const PACKAGE_SOURCE = /(?:^|\/)packages\/[^/]+\/src\/.+\.[mc]?tsx?(?:\/|$)/;

/** A script of a `scripts` folder that plain Node may run; test files run under vitest. */
export function isBuildScript(file) {
  return (
    /(?:^|\/)scripts\/.+\.[mc]?js$/.test(file) &&
    !/\.test\.[mc]?js$/.test(file) &&
    !/^packages\/[^/]+\/src\//.test(file)
  );
}

export function isRuntimeSourceLoad(node) {
  return (
    ts.isCallExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === "loadRuntimeSource"
  );
}

function insideLoader(node) {
  for (let current = node.parent; current; current = current.parent) {
    if (isRuntimeSourceLoad(current)) return true;
  }
  return false;
}

/** Module path expressions the file loads: static, `export from`, `import()` and `require()`. */
function loadedPaths(sf) {
  return allNodes(sf).flatMap((node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const typeOnly = ts.isImportDeclaration(node)
        ? node.importClause?.isTypeOnly
        : node.isTypeOnly;
      return node.moduleSpecifier && !typeOnly ? [node.moduleSpecifier] : [];
    }
    const loads =
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === "require"));
    return loads && node.arguments[0] ? [node.arguments[0]] : [];
  });
}

const PATH_BUILDERS = new Set(["join", "resolve", "pathToFileURL", "fileURLToPath", "URL"]);

/** Whether an expression computes something other than a path, so its strings are not one. */
function buildsNoPath(node) {
  if (ts.isAwaitExpression(node)) return true;
  if (!ts.isCallExpression(node) && !ts.isNewExpression(node)) return false;
  const callee = node.expression;
  return !PATH_BUILDERS.has(ts.isPropertyAccessExpression(callee) ? callee.name.text : callee.text);
}

/** String pieces of a path expression, following names to the file's own `const` initializers. */
function pathPieces(node, constants, seen = new Set()) {
  if (buildsNoPath(node)) return [];
  if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node)) return [node.text];
  if (ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) return [node.text];
  if (ts.isIdentifier(node)) {
    const value = constants.get(node.text);
    if (!value || seen.has(node.text)) return [];
    return pathPieces(value, constants, new Set([...seen, node.text]));
  }
  const pieces = [];
  ts.forEachChild(node, (child) => {
    pieces.push(...pathPieces(child, constants, seen));
  });
  return pieces;
}

/** `{ line, specifier }` for every package source the script `file` loads outside the helper. */
export function directSourceImports(sf, file) {
  const constants = new Map(
    allNodes(sf)
      .filter((node) => ts.isVariableDeclaration(node) && ts.isIdentifier(node.name))
      .map((node) => [node.name.text, node.initializer])
  );
  return loadedPaths(sf).flatMap((node) => {
    if (insideLoader(node)) return [];
    const literal = ts.isStringLiteralLike(node) ? node.text : undefined;
    // `path.join` segments and `new URL` arguments read as one path once joined.
    const specifier = literal?.startsWith(".")
      ? path.posix.join(path.posix.dirname(file), literal)
      : (literal ?? pathPieces(node, constants).join("/"));
    return PACKAGE_SOURCE.test(specifier) ? [{ line: lineOf(sf, node), specifier }] : [];
  });
}
