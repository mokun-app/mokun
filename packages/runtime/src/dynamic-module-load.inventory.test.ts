/**
 * Mokun never loads code from a path or specifier it did not write itself. A
 * `require(x)` / `import(x)` with a non-literal specifier runs whatever sits at
 * `x` inside the host process (IPC token, provider keys) — a workspace-writable
 * `node_modules` would be a sandbox escape. Literal specifiers resolve from
 * Mokun's own install; every other site is listed here with the reason its
 * specifier is not model- or workspace-controlled.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { findWorkspaceFiles } from "./workspace/workspace-scan-utils.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

/** Reviewed non-literal loads, `file` -> why the specifier is Mokun-owned. */
const DYNAMIC_LOAD_ALLOW: Record<string, string> = {
  "packages/host/src/commands/terminal-client.ts":
    "one of two constant places relative to the running host's own file",
  "packages/runtime/src/tools/document/pdfjs-loader.ts":
    "URL built from require.resolve of the bundled pdfjs-dist package",
  "packages/runtime/src/tools/document/formats/xlsx.ts":
    "constant package name typed as string to keep the optional dependency out of the type graph"
};

function isLiteral(node: ts.Expression | undefined): boolean {
  return (
    node !== undefined && (ts.isStringLiteralLike(node) || ts.isNoSubstitutionTemplateLiteral(node))
  );
}

/** `createRequire(x)` and the member form `Module.createRequire(x)`. */
function isCreateRequire(callee: ts.Expression): boolean {
  if (ts.isIdentifier(callee)) return callee.text === "createRequire";
  return ts.isPropertyAccessExpression(callee) && callee.name.text === "createRequire";
}

/** A `require` rooted anywhere but Mokun's own module resolves from a path someone else may write. */
function isOwnRequireBase(call: ts.CallExpression): boolean {
  const base = call.arguments[0];
  return base !== undefined && base.getText() === "import.meta.url";
}

function isRequireCallee(callee: ts.Expression, bound: ReadonlySet<string>): boolean {
  if (ts.isIdentifier(callee)) return callee.text === "require" || bound.has(callee.text);
  if (ts.isCallExpression(callee)) return isCreateRequire(callee.expression);
  if (ts.isPropertyAccessExpression(callee)) {
    return callee.name.text === "require" && callee.expression.getText() === "module";
  }
  return false;
}

export function dynamicLoads(file: string, source: string): string[] {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const hits: string[] = [];
  const bound = new Set<string>();
  function bind(node: ts.Node): void {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer !== undefined &&
      ts.isCallExpression(node.initializer) &&
      isCreateRequire(node.initializer.expression)
    ) {
      bound.add(node.name.text);
    }
    ts.forEachChild(node, bind);
  }
  bind(tree);
  const at = (node: ts.Node): string =>
    `${file}:${tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1}`;
  function visit(node: ts.Node): void {
    if (ts.isCallExpression(node)) {
      if (isCreateRequire(node.expression) && !isOwnRequireBase(node)) hits.push(at(node));
      const isImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
      if ((isImport || isRequireCallee(node.expression, bound)) && !isLiteral(node.arguments[0])) {
        hits.push(at(node));
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return hits;
}

describe("dynamic module loading", () => {
  it("no non-literal require/import outside the reviewed list", async () => {
    const hits: string[] = [];
    for (const directory of ["packages/runtime/src", "packages/host/src"]) {
      const files = await findWorkspaceFiles({
        workspaceRoot: path.join(ROOT, directory),
        limit: Number.MAX_SAFE_INTEGER,
        filePattern: /\.ts$/
      });
      for (const relative of files) {
        if (/\.(test|generated)\.ts$|\.d\.ts$/.test(relative)) continue;
        const file = path.posix.join(directory, relative);
        if (file in DYNAMIC_LOAD_ALLOW) continue;
        hits.push(...dynamicLoads(file, readFileSync(path.join(ROOT, file), "utf8")));
      }
    }
    expect(hits).toEqual([]);
  });

  it("detects variable specifiers and accepts literals", () => {
    const source = [
      `const r = createRequire(import.meta.url); const require_ = createRequire(u);`,
      `r("typescript"); r(local); require_(p); import(spec); import("node:fs"); createRequire(u)(x);`
    ].join("\n");
    // Four variable loads, plus the two createRequire(u) roots that are not import.meta.url.
    expect(dynamicLoads("f.ts", source)).toHaveLength(6);
  });

  it("requires createRequire to be rooted at import.meta.url, in both forms", () => {
    expect(dynamicLoads("f.ts", `createRequire(workspaceFile)("typescript");`)).toHaveLength(1);
    expect(
      dynamicLoads("f.ts", `const r = Module.createRequire(dir); r("typescript");`)
    ).toHaveLength(1);
    expect(
      dynamicLoads("f.ts", `const r = Module.createRequire(import.meta.url); r("typescript");`)
    ).toEqual([]);
    expect(dynamicLoads("f.ts", `const r = createRequire(import.meta.url); r(spec);`)).toHaveLength(
      1
    );
  });
});
