/**
 * No empty catch blocks in productive runtime / cli code. Continuing past an
 * error on purpose goes through `noteSuppressedError` (`utils/unknown-error.ts`),
 * which names the site and states whether the throw was a probe answer or a
 * best-effort step that did not happen. The same holds for a `.catch` callback and a catch block
 * that returns a literal without ever looking at the error.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { findWorkspaceFiles } from "./tools/workspace/workspace-scan-utils.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

function emptyCatches(file: string, source: string): string[] {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const hits: string[] = [];
  function visit(node: ts.Node): void {
    const statements = ts.isCatchClause(node) ? node.block.statements : undefined;
    const onlyNoopExpression =
      statements?.length === 1 &&
      ts.isExpressionStatement(statements[0]!) &&
      (ts.isVoidExpression(statements[0]!.expression) ||
        statements[0]!.expression.kind === ts.SyntaxKind.OmittedExpression);
    if (ts.isCatchClause(node) && (statements?.length === 0 || onlyNoopExpression)) {
      hits.push(`${file}:${tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1}`);
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return hits;
}

const CONSTANT_NAME = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/;

/**
 * A value that says nothing about the failure: `null`, `[]`, `{}`, `false`, `0`, `""`,
 * `undefined`, an empty `new Map()` / `new Set()`, or a module constant such as `EMPTY_REPORT`.
 */
function isLiteralValue(expression: ts.Expression | undefined): boolean {
  if (!expression) return true;
  if (ts.isAsExpression(expression) || ts.isParenthesizedExpression(expression)) {
    return isLiteralValue(expression.expression);
  }
  return (
    expression.kind === ts.SyntaxKind.NullKeyword ||
    expression.kind === ts.SyntaxKind.TrueKeyword ||
    expression.kind === ts.SyntaxKind.FalseKeyword ||
    (ts.isIdentifier(expression) && expression.text === "undefined") ||
    ts.isVoidExpression(expression) ||
    ts.isNumericLiteral(expression) ||
    ts.isStringLiteralLike(expression) ||
    (ts.isPrefixUnaryExpression(expression) && ts.isNumericLiteral(expression.operand)) ||
    (ts.isIdentifier(expression) && CONSTANT_NAME.test(expression.text)) ||
    (ts.isNewExpression(expression) && (expression.arguments?.length ?? 0) === 0) ||
    (ts.isArrayLiteralExpression(expression) && expression.elements.length === 0) ||
    (ts.isObjectLiteralExpression(expression) && expression.properties.length === 0)
  );
}

/** Whether `scope` reads one of `names`, reports through `noteSuppressedError` or throws. */
function looksAtError(scope: ts.Node, names: Set<string>): boolean {
  let found = false;
  function visit(node: ts.Node): void {
    if (found) return;
    found =
      ts.isThrowStatement(node) ||
      (ts.isIdentifier(node) &&
        isValueReference(node) &&
        (names.has(node.text) || node.text === "noteSuppressedError"));
    if (!found) ts.forEachChild(node, visit);
  }
  visit(scope);
  return found;
}

/**
 * Handlers that swallow an error without ever looking at it: a `.catch` callback that ignores its
 * argument, and a catch block that only returns a literal (or continues / breaks).
 */
function silentErrorHandlers(file: string, source: string): string[] {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const hits: string[] = [];
  const at = (node: ts.Node): string =>
    `${file}:${tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1}`;
  function visit(node: ts.Node): void {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "catch" &&
      node.arguments.length === 1
    ) {
      const callback = node.arguments[0]!;
      if (ts.isArrowFunction(callback) || ts.isFunctionExpression(callback)) {
        const names = new Set(callback.parameters.flatMap((p) => declaredNames(p.name)));
        if (!looksAtError(callback.body, names)) hits.push(at(node));
      }
    }
    if (ts.isCatchClause(node) && node.block.statements.length > 0) {
      const names = new Set(
        node.variableDeclaration ? declaredNames(node.variableDeclaration.name) : []
      );
      const onlyLiteralExits = node.block.statements.every(
        (statement) =>
          ts.isContinueStatement(statement) ||
          ts.isBreakStatement(statement) ||
          (ts.isReturnStatement(statement) && isLiteralValue(statement.expression))
      );
      if (onlyLiteralExits && !looksAtError(node.block, names)) hits.push(at(node));
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return hits;
}

const PAGE_SCRIPT_CALLS = new Set([
  "evaluate",
  "evaluateHandle",
  "addInitScript",
  "$eval",
  "$$eval"
]);

/** Top-level names of a module: its value imports and its own declarations. */
function moduleBindings(tree: ts.SourceFile): {
  names: Set<string>;
  functions: Map<string, ts.FunctionLikeDeclaration>;
} {
  const names = new Set<string>();
  const functions = new Map<string, ts.FunctionLikeDeclaration>();
  for (const statement of tree.statements) {
    if (ts.isImportDeclaration(statement)) {
      const clause = statement.importClause;
      if (!clause || clause.isTypeOnly) continue;
      if (clause.name) names.add(clause.name.text);
      const bindings = clause.namedBindings;
      if (bindings && ts.isNamespaceImport(bindings)) names.add(bindings.name.text);
      if (bindings && ts.isNamedImports(bindings)) {
        for (const element of bindings.elements)
          if (!element.isTypeOnly) names.add(element.name.text);
      }
    } else if (ts.isFunctionDeclaration(statement) && statement.name) {
      names.add(statement.name.text);
      functions.set(statement.name.text, statement);
    } else if (
      (ts.isClassDeclaration(statement) || ts.isEnumDeclaration(statement)) &&
      statement.name
    ) {
      names.add(statement.name.text);
    } else if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        for (const name of declaredNames(declaration.name)) names.add(name);
        const init = declaration.initializer;
        if (
          ts.isIdentifier(declaration.name) &&
          init &&
          (ts.isArrowFunction(init) || ts.isFunctionExpression(init))
        ) {
          functions.set(declaration.name.text, init);
        }
      }
    }
  }
  return { names, functions };
}

function declaredNames(name: ts.BindingName): string[] {
  if (ts.isIdentifier(name)) return [name.text];
  return name.elements.flatMap((element) =>
    ts.isOmittedExpression(element) ? [] : declaredNames(element.name)
  );
}

/** Names the callback declares itself (parameters, locals, nested functions, catch bindings). */
function localNames(callback: ts.Node): Set<string> {
  const names = new Set<string>();
  function walk(node: ts.Node): void {
    if (ts.isParameter(node) || ts.isVariableDeclaration(node)) {
      for (const name of declaredNames(node.name)) names.add(name);
    }
    if ((ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node)) && node.name) {
      names.add(node.name.text);
    }
    ts.forEachChild(node, walk);
  }
  walk(callback);
  return names;
}

/** An identifier that reads a binding, not a property name or a type. */
function isValueReference(node: ts.Identifier): boolean {
  const parent = node.parent;
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false;
  if ((ts.isPropertyAssignment(parent) || ts.isMethodDeclaration(parent)) && parent.name === node)
    return false;
  for (let p: ts.Node | undefined = parent; p; p = p.parent) {
    if (ts.isTypeNode(p)) return false;
    if (ts.isFunctionLike(p) || ts.isBlock(p)) return true;
  }
  return true;
}

/**
 * A callback handed to Playwright — inline, or a module function passed by name — is
 * serialized into the browser, where the module does not exist: an import or a module-level
 * helper or constant used there throws ReferenceError instead of doing its job.
 */
function moduleBindingsInPageCallbacks(file: string, source: string): string[] {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const { names, functions } = moduleBindings(tree);
  const hits: string[] = [];
  const inspected = new Set<ts.Node>();
  function inspect(callback: ts.FunctionLikeDeclaration): void {
    if (inspected.has(callback)) return;
    inspected.add(callback);
    const locals = localNames(callback);
    function walk(node: ts.Node): void {
      if (
        ts.isIdentifier(node) &&
        names.has(node.text) &&
        !locals.has(node.text) &&
        isValueReference(node)
      ) {
        hits.push(
          `${file}:${tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1} ${node.text}`
        );
      }
      ts.forEachChild(node, walk);
    }
    if (callback.body) walk(callback.body);
    for (const parameter of callback.parameters)
      if (parameter.initializer) walk(parameter.initializer);
  }
  function visit(node: ts.Node): void {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      PAGE_SCRIPT_CALLS.has(node.expression.name.text)
    ) {
      const callback = node.arguments[0];
      if (callback && (ts.isArrowFunction(callback) || ts.isFunctionExpression(callback))) {
        inspect(callback);
      } else if (callback && ts.isIdentifier(callback)) {
        const named = functions.get(callback.text);
        if (named) inspect(named);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return hits;
}

/**
 * Tool and page content is text the model reads; whether a call failed is a field the producer
 * sets (`WebFetchPageResult.failure`, a result envelope, `isToolResultFailure`). A
 * `startsWith("Error…")` on that text rejects every real page or file that opens with the word.
 */
function errorPrefixChecks(file: string, source: string): string[] {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const hits: string[] = [];
  function visit(node: ts.Node): void {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "startsWith"
    ) {
      const prefix = node.arguments[0];
      if (prefix && ts.isStringLiteralLike(prefix) && prefix.text.startsWith("Error")) {
        hits.push(`${file}:${tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1}`);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return hits;
}

/** Productive sources (no tests, no declarations) under the repo-relative `directories`. */
async function productSources(
  directories: string[]
): Promise<Array<{ file: string; source: string }>> {
  const sources: Array<{ file: string; source: string }> = [];
  for (const directory of directories) {
    const files = await findWorkspaceFiles({
      workspaceRoot: path.join(ROOT, directory),
      limit: Number.MAX_SAFE_INTEGER,
      filePattern: /\.ts$/
    });
    for (const relative of files) {
      if (relative.endsWith(".test.ts") || relative.endsWith(".d.ts")) continue;
      const file = path.posix.join(directory, relative);
      sources.push({ file, source: readFileSync(path.join(ROOT, file), "utf8") });
    }
  }
  return sources;
}

/**
 * Silent handlers that stay, per file; the count only goes down. Some cannot report: the
 * reporter itself, code compiled into the browser bundles (`npm run whiteboard:bundle`
 * regenerates them) and the dashboard page functions serialized by `fn.toString()`. The rest sit
 * in functions already over their `function-length.baseline.json` row, which may not grow.
 */
const SILENT_HANDLER_BASELINE: Record<string, number> = {
  "packages/runtime/src/utils/unknown-error.ts": 1,
  "packages/cli/src/gui/memory-bootstrap.ts": 1,
  "packages/cli/src/gui/idle-fork-pass.ts": 1,
  "packages/runtime/src/tools/browser-verify/run-core.ts": 4,
  "packages/runtime/src/design-preview-agent/inline-text.ts": 1,
  "packages/runtime/src/design-preview-agent/page-functions.ts": 1,
  "packages/runtime/src/design-preview-agent/page-overlays.ts": 2,
  "packages/runtime/src/design-preview-agent/protocol-values.ts": 1,
  "packages/runtime/src/tools/definitions/handlers/tool-arg-utils.ts": 2,
  "packages/runtime/src/whiteboard/whiteboard-document.ts": 1,
  "packages/runtime/src/whiteboard-editor/clipboard.ts": 1,
  "packages/runtime/src/whiteboard-editor/entry.ts": 1,
  "packages/runtime/src/whiteboard-editor/host-standalone.ts": 1,
  "packages/runtime/src/whiteboard-editor/images.ts": 1,
  "packages/runtime/src/whiteboard-editor/state.ts": 2,
  "packages/runtime/src/whiteboard-editor/ui-workshop.ts": 1
};

describe("error observability inventory", () => {
  it("has no empty catch blocks in productive runtime and cli code", async () => {
    const hits = (await productSources(["packages/runtime/src", "packages/cli/src"])).flatMap(
      ({ file, source }) => emptyCatches(file, source)
    );
    // Fix: `catch (error) { noteSuppressedError("<module>.<function>", error, "probe" | "best-effort"); }`
    expect(hits).toEqual([]);
  });

  it("keeps silent handlers at their frozen per-file counts", async () => {
    const counts: Record<string, number> = {};
    for (const { file, source } of await productSources([
      "packages/runtime/src",
      "packages/cli/src"
    ])) {
      const hits = silentErrorHandlers(file, source);
      if (hits.length > 0) counts[file] = hits.length;
    }
    const grown = Object.entries(counts)
      .filter(([file, count]) => count > (SILENT_HANDLER_BASELINE[file] ?? 0))
      .map(([file, count]) => `${file}: ${count} > frozen ${SILENT_HANDLER_BASELINE[file] ?? 0}`);
    // Fix: `catch (error) { noteSuppressedError("<module>.<function>", error, "probe" | "best-effort"); return null; }`
    // and `.catch((error: unknown) => { noteSuppressedError(…); return null; })`.
    expect(grown).toEqual([]);
    const stale = Object.entries(SILENT_HANDLER_BASELINE)
      .filter(([file, frozen]) => (counts[file] ?? 0) < frozen)
      .map(([file, frozen]) => `${file}: ${counts[file] ?? 0} < frozen ${frozen}`);
    // Lower or delete these rows so the class only shrinks.
    expect(stale).toEqual([]);
  });

  it("flags a swallowing .catch callback and a literal-returning catch block", () => {
    const silent = (code: string): number => silentErrorHandlers("a.ts", code).length;
    expect(silent("save().catch(() => {});")).toBe(1);
    expect(silent("save().catch(() => undefined);")).toBe(1);
    expect(silent('read().catch(() => "");')).toBe(1);
    expect(silent("read().catch(() => null);")).toBe(1);
    expect(silent("read().catch((_error) => []);")).toBe(1);
    expect(silent("try { run(); } catch { return null; }")).toBe(1);
    expect(silent("try { run(); } catch (e) { return false; }")).toBe(1);
    expect(silent("for (const x of xs) { try { run(x); } catch { continue; } }")).toBe(1);
    expect(silent("try { run(); } catch { return []; }")).toBe(1);
    expect(silent("try { run(); } catch { return EMPTY_REPORT; }")).toBe(1);
    expect(silent("try { run(); } catch { return new Map(); }")).toBe(1);
    expect(silent("read().catch(() => NO_ROWS);")).toBe(1);
  });

  it("accepts handlers that report, rethrow, use the error or do real work", () => {
    const silent = (code: string): number => silentErrorHandlers("a.ts", code).length;
    expect(
      silent('save().catch((error) => { noteSuppressedError("a.save", error, "best-effort"); });')
    ).toBe(0);
    expect(silent("save().catch((error) => log(error));")).toBe(0);
    expect(silent("save().catch((error) => { throw wrap(error); });")).toBe(0);
    expect(silent("read().catch(() => { throw new Error('gone'); });")).toBe(0);
    expect(silent("try { run(); } catch (e) { return { ok: false, error: String(e) }; }")).toBe(0);
    expect(silent("try { run(); } catch { return fallback(); }")).toBe(0);
    expect(silent("try { run(); } catch { cleanup(); return null; }")).toBe(0);
    expect(
      silent('try { run(); } catch (e) { noteSuppressedError("a.run", e, "probe"); return null; }')
    ).toBe(0);
    // `console.error` names a property, not the caught binding.
    expect(silent("save().catch((error) => { console.error('x'); });")).toBe(1);
  });

  it.each(["/* ignore */", "/* best effort */", "/* optional */", "/* intentional */"])(
    "comments cannot approve an empty catch: %s",
    (comment) => {
      expect(emptyCatches("file.ts", `try { saveRequired(); } catch { ${comment} }`)).toHaveLength(
        1
      );
    }
  );

  it("treats void-expression catches as empty catches", () => {
    expect(emptyCatches("a.ts", "try { save(); } catch { void 0; }")).toHaveLength(1);
    expect(emptyCatches("a.ts", "try { save(); } catch { void optionalProbe(); }")).toHaveLength(1);
  });

  it("accepts a catch that rethrows or names the suppression", () => {
    expect(emptyCatches("a.ts", "try { save(); } catch (error) { throw error; }")).toEqual([]);
    expect(
      emptyCatches(
        "a.ts",
        'try { probe(); } catch (error) { noteSuppressedError("a.probe", error, "probe"); }'
      )
    ).toEqual([]);
  });
  it("keeps module bindings out of callbacks serialized into the browser", async () => {
    const files = await findWorkspaceFiles({
      workspaceRoot: path.join(ROOT, "packages/runtime/src"),
      limit: Number.MAX_SAFE_INTEGER,
      filePattern: /\.ts$/
    });
    const hits = files
      .filter((relative) => !relative.endsWith(".test.ts") && !relative.endsWith(".d.ts"))
      .flatMap((relative) => {
        const file = path.posix.join("packages/runtime/src", relative);
        return moduleBindingsInPageCallbacks(file, readFileSync(path.join(ROOT, file), "utf8"));
      });
    // Fix: build the value inside the callback (`String(error)`) or throw and format on the host.
    expect(hits).toEqual([]);
  });

  it("flags imports and module helpers in inline and named page callbacks", () => {
    const source = [
      'import { unknownErrorMessage } from "./unknown-error.js";',
      "const LIMIT = 3;",
      "function describeError(error: unknown) { return String(error); }",
      "const inPage = (expr: string) => { try { return eval(expr); } catch (e) { return describeError(e); } };",
      "await page.evaluate(() => { try { run(); } catch (e) { return unknownErrorMessage(e); } });",
      "await page.evaluate(inPage, 'document.title');",
      "await page.evaluate(() => document.querySelectorAll('li').length > LIMIT);"
    ].join("\n");
    expect(moduleBindingsInPageCallbacks("a.ts", source).sort()).toEqual([
      "a.ts:4 describeError",
      "a.ts:5 unknownErrorMessage",
      "a.ts:7 LIMIT"
    ]);
  });

  it("accepts callbacks that only use their own names, arguments and browser globals", () => {
    const source = [
      "const SCRIPT = 'document.title';",
      "const label = 'x';",
      "const inPage = (label: string) => { const items = [...document.querySelectorAll(label)]; return { label, count: items.length }; };",
      "await page.evaluate(inPage, label);",
      "await page.evaluate(SCRIPT);",
      "await page.evaluate(({ selector }: { selector: string }) => document.querySelector(selector)?.textContent, { selector: label });"
    ].join("\n");
    expect(moduleBindingsInPageCallbacks("a.ts", source)).toEqual([]);
  });
  it("reads no tool or page content for an Error prefix in the tool layer", async () => {
    const directory = "packages/runtime/src/tools";
    const files = await findWorkspaceFiles({
      workspaceRoot: path.join(ROOT, directory),
      limit: Number.MAX_SAFE_INTEGER,
      filePattern: /\.ts$/
    });
    const hits = files
      .filter((relative) => !relative.endsWith(".test.ts") && !relative.endsWith(".d.ts"))
      .flatMap((relative) => {
        const file = path.posix.join(directory, relative);
        return errorPrefixChecks(file, readFileSync(path.join(ROOT, file), "utf8"));
      });
    // Fix: carry the failure as a field on the producer's result and read that field.
    expect(hits).toEqual([]);
  });

  it("flags an Error prefix test on content and leaves other startsWith calls alone", () => {
    const source = [
      'if (page.content.startsWith("Error")) fail();',
      "if (result.startsWith(`Error: x`)) fail();",
      'if (text.startsWith("http")) follow();',
      "if (text.startsWith(prefix)) follow();"
    ].join("\n");
    expect(errorPrefixChecks("a.ts", source)).toEqual(["a.ts:1", "a.ts:2"]);
  });
});
