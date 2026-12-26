/**
 * Phase 3C/3D — catch(any) elimination, suppression hygiene, any ratchet.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { beforeAll, describe, expect, it } from "vitest";
import { extractComments } from "../../../scripts/release/product-source-scan.mjs";
import { allNodes, parseSource } from "../../../scripts/release/source-ast.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const PRODUCT_ROOTS = [
  path.join(REPO_ROOT, "packages/runtime/src"),
  path.join(REPO_ROOT, "packages/host/src"),
  path.join(REPO_ROOT, "packages/core/src"),
  path.join(REPO_ROOT, "apps/tauri-gui/src")
];

/** Every `any` keyword in a type position (`: any`, `as any`, `any[]`, `Record<string, any>`). */
export const PRODUCT_EXPLICIT_ANY_BASELINE = 11;

const TS_IGNORE = /@ts-ignore\b/;
const FILE_WIDE_ESLINT_DISABLE = /^[/ *]*eslint-disable(?!-next-line|-line)\b/m;

/** Where an unknown → plain-object narrowing may be defined; everyone else imports one of these. */
const RECORD_HELPER_OWNERS = new Set([
  "packages/runtime/src/utils/unknown-record.ts",
  "apps/tauri-gui/src/domain/is-record.ts",
  // Browser-safe IPC entry for the Tauri client; keeps its imports minimal.
  "packages/runtime/src/ipc/browser.ts"
]);
const RECORD_HELPER_NAME = /^(?:isRecord|isObject|isPlainObject|asRecord)$/;

/** Owner of `truncate` (grapheme-safe cut with an optional suffix). Tauri has no runtime import. */
const TRUNCATE_OWNER = "packages/runtime/src/utils/text-utils.ts";
const TRUNCATE_SCOPE_ROOTS = ["packages/runtime/src/", "packages/host/src/", "packages/core/src/"];

/** `catch (e: any)` clauses. */
function hasCatchAny(sf: ts.SourceFile): boolean {
  return allNodes(sf).some(
    (node) =>
      ts.isCatchClause(node) && node.variableDeclaration?.type?.kind === ts.SyntaxKind.AnyKeyword
  );
}

/** Whether a comment (not a string that looks like one) carries a `@ts-ignore` directive. */
function hasTsIgnore(sf: ts.SourceFile): boolean {
  return extractComments(sf).some(({ text }) => TS_IGNORE.test(text));
}

function hasFileWideEslintDisable(sf: ts.SourceFile): boolean {
  return extractComments(sf).some(({ text }) => FILE_WIDE_ESLINT_DISABLE.test(text));
}

/** The expression a call / member / index chain starts from: `e.message.slice(0, 9)` → `e.message`. */
function chainStart(expression: ts.Expression): ts.Expression {
  let node = expression;
  for (;;) {
    if (ts.isCallExpression(node) || ts.isElementAccessExpression(node)) node = node.expression;
    else if (ts.isPropertyAccessExpression(node) && node.name.text !== "message")
      node = node.expression;
    else return node;
  }
}

/**
 * `e instanceof Error ? e.message : <anything>` (also `e.message.slice(…)`) and
 * `e instanceof Error ? e : new Error(String(e))` — spelled out instead of `unknownErrorMessage`
 * (the fallback is its second argument) or `toError`.
 */
function hasInlineErrorMessage(sf: ts.SourceFile): boolean {
  return allNodes(sf).some((node) => {
    if (!ts.isConditionalExpression(node)) return false;
    const { condition, whenTrue, whenFalse } = node;
    if (
      !ts.isBinaryExpression(condition) ||
      condition.operatorToken.kind !== ts.SyntaxKind.InstanceOfKeyword ||
      !ts.isIdentifier(condition.right) ||
      condition.right.text !== "Error"
    ) {
      return false;
    }
    const subject = condition.left.getText(sf);
    if (chainStart(whenTrue).getText(sf) === `${subject}.message`) return true;
    return (
      whenTrue.getText(sf) === subject &&
      ts.isNewExpression(whenFalse) &&
      whenFalse.expression.getText(sf) === "Error" &&
      whenFalse.arguments?.length === 1 &&
      whenFalse.arguments[0]!.getText(sf) === `String(${subject})`
    );
  });
}

/** Counts every `any` keyword in a type position, whatever form it takes. */
function countAnyKeywords(sf: ts.SourceFile): number {
  return allNodes(sf).filter((node) => node.kind === ts.SyntaxKind.AnyKeyword).length;
}

const INLINE_ERROR_MESSAGE_OWNERS = new Set([
  "packages/runtime/src/utils/unknown-error.ts",
  "apps/tauri-gui/src/domain/unknown-error.ts"
]);
/**
 * `checkpoint-subject-changes.ts` reports a thrown value's text only when it is an `Error`;
 * `host-standalone.ts` is compiled into `whiteboard-editor-bundle.generated.ts` (`npm run whiteboard:bundle`).
 */
const INLINE_ERROR_MESSAGE_FROZEN = [
  "packages/runtime/src/checkpoints/checkpoint-subject-changes.ts",
  "packages/runtime/src/whiteboard-editor/host-standalone.ts"
];

const SOURCE_RULES = {
  catchAny: hasCatchAny,
  tsIgnore: hasTsIgnore,
  eslintDisable: hasFileWideEslintDisable,
  inlineErrorMessage: hasInlineErrorMessage
};
type SourceRule = keyof typeof SOURCE_RULES;

let scannedProduct: Record<SourceRule, string[]> | undefined;
let scannedAnyKeywords = 0;

/** Repo-relative product files breaking `rule`; one parse per file serves every rule. */
function productFilesBreaking(rule: SourceRule): string[] {
  if (!scannedProduct) {
    const hits: Record<SourceRule, string[]> = {
      catchAny: [],
      tsIgnore: [],
      eslintDisable: [],
      inlineErrorMessage: []
    };
    for (const abs of allProductFiles()) {
      const sf = parseSource(readFileSync(abs, "utf8"), abs);
      scannedAnyKeywords += countAnyKeywords(sf);
      for (const name of Object.keys(SOURCE_RULES) as SourceRule[]) {
        if (SOURCE_RULES[name](sf)) hits[name].push(relPath(abs));
      }
    }
    scannedProduct = hits;
  }
  return scannedProduct[rule];
}

function walkProductTs(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist") continue;
    const abs = path.join(dir, name);
    const st = statSync(abs);
    if (st.isDirectory()) {
      walkProductTs(abs, out);
      continue;
    }
    if (
      /\.tsx?$/.test(name) &&
      !name.endsWith(".d.ts") &&
      !name.endsWith(".test.ts") &&
      !name.endsWith(".test.tsx") &&
      !name.endsWith(".inventory.test.ts")
    ) {
      out.push(abs);
    }
  }
  return out;
}

function allProductFiles(): string[] {
  return PRODUCT_ROOTS.flatMap((root) => walkProductTs(root));
}

type FunctionLike = ts.FunctionDeclaration | ts.ArrowFunction | ts.FunctionExpression;

/** Named function declarations and `const name = () => …` bindings of one source file. */
function namedFunctions(text: string, fileName: string): Array<{ name: string; fn: FunctionLike }> {
  const kind = fileName.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, false, kind);
  const found: Array<{ name: string; fn: FunctionLike }> = [];
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionDeclaration(node) && node.name) {
      found.push({ name: node.name.text, fn: node });
    } else if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))
    ) {
      found.push({ name: node.name.text, fn: node.initializer });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

function isRecordOfUnknown(type: ts.TypeNode | undefined): boolean {
  return (
    type !== undefined &&
    ts.isTypeReferenceNode(type) &&
    ts.isIdentifier(type.typeName) &&
    type.typeName.text === "Record" &&
    type.typeArguments?.length === 2 &&
    type.typeArguments[0]?.kind === ts.SyntaxKind.StringKeyword &&
    type.typeArguments[1]?.kind === ts.SyntaxKind.UnknownKeyword
  );
}

/** `value is Record<string, unknown>` or `Record<string, unknown>` optionally `| undefined | null`. */
function returnsRecord(type: ts.TypeNode | undefined): boolean {
  if (type === undefined) return false;
  if (ts.isTypePredicateNode(type)) return isRecordOfUnknown(type.type);
  if (!ts.isUnionTypeNode(type)) return isRecordOfUnknown(type);
  const rest = type.types.filter(
    (member) =>
      member.kind !== ts.SyntaxKind.UndefinedKeyword &&
      !(ts.isLiteralTypeNode(member) && member.literal.kind === ts.SyntaxKind.NullKeyword)
  );
  return rest.length === 1 && isRecordOfUnknown(rest[0]);
}

/**
 * A body that only tests `typeof … "object"` and `Array.isArray`. A function that parses JSON,
 * coerces, or delegates to another helper is a domain reader with a record-shaped signature.
 */
function onlyNarrows(fn: FunctionLike): boolean {
  let testsObject = false;
  let foreignCall = false;
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteral(node) && node.text === "object") testsObject = true;
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const isArrayIsArray =
        ts.isPropertyAccessExpression(callee) &&
        ts.isIdentifier(callee.expression) &&
        callee.expression.text === "Array" &&
        callee.name.text === "isArray";
      if (!isArrayIsArray) foreignCall = true;
    }
    ts.forEachChild(node, visit);
  };
  if (fn.body) visit(fn.body);
  return testsObject && !foreignCall;
}

/** Local unknown → plain-object narrowings, whatever their name. */
export function findRecordHelperCopies(text: string, fileName = "probe.ts"): string[] {
  if (!/Record<string,\s*unknown>|isRecord|isObject|isPlainObject|asRecord/.test(text)) return [];
  return namedFunctions(text, fileName)
    .filter(({ name, fn }) => {
      const [param, ...more] = fn.parameters;
      if (!param || more.length > 0) return false;
      if (RECORD_HELPER_NAME.test(name)) return true;
      return (
        param.type?.kind === ts.SyntaxKind.UnknownKeyword &&
        returnsRecord(fn.type) &&
        onlyNarrows(fn)
      );
    })
    .map(({ name }) => name);
}

/** Functions named `truncate`; `truncateX` helpers with their own contract are not copies. */
export function findTruncateCopies(text: string, fileName = "probe.ts"): string[] {
  if (!text.includes("truncate")) return [];
  return namedFunctions(text, fileName)
    .filter(({ name }) => name === "truncate")
    .map(({ name }) => name);
}

function relPath(abs: string): string {
  return path.relative(REPO_ROOT, abs).split(path.sep).join("/");
}

describe("type and suppression hygiene inventory (Phase 3)", () => {
  // One parse of every product file feeds the four source rules.
  beforeAll(() => {
    productFilesBreaking("catchAny");
  }, 120_000);

  it("forbids productive catch (err: any)", () => {
    expect(productFilesBreaking("catchAny")).toEqual([]);
  });

  it("forbids productive @ts-ignore", () => {
    expect(productFilesBreaking("tsIgnore")).toEqual([]);
  });

  it("forbids file-wide eslint-disable in productive TypeScript", () => {
    expect(productFilesBreaking("eslintDisable")).toEqual([]);
  });

  it("ratchets productive explicit any count (no growth beyond the baseline)", () => {
    productFilesBreaking("catchAny");
    // Use `unknown` and narrow: `Record<string, unknown>`, `unknown[]`, `Promise<unknown>`.
    expect(scannedAnyKeywords).toBeLessThanOrEqual(PRODUCT_EXPLICIT_ANY_BASELINE);
  });

  it("counts every any keyword in a type position, not only `: any` and `as any`", () => {
    const count = (code: string): number => countAnyKeywords(parseSource(code, "probe.ts"));
    expect(count("let a: any; const b = c as any;")).toBe(2);
    expect(count("let r: Record<string, any>; let l: any[]; let p: Promise<any>;")).toBe(3);
    expect(count("let ok: Record<string, unknown>; const note = 'x: any';")).toBe(0);
  });

  it("keeps unknown → record narrowing on its shared owners", () => {
    const hits: string[] = [];
    for (const abs of allProductFiles()) {
      const rel = relPath(abs);
      if (RECORD_HELPER_OWNERS.has(rel)) continue;
      const names = findRecordHelperCopies(readFileSync(abs, "utf8"), abs);
      for (const name of names) hits.push(`${rel}: ${name}`);
    }
    expect(hits).toEqual([]);
  });

  it("keeps truncate on its owner in text-utils", () => {
    const hits: string[] = [];
    for (const abs of allProductFiles()) {
      const rel = relPath(abs);
      if (rel === TRUNCATE_OWNER || !TRUNCATE_SCOPE_ROOTS.some((root) => rel.startsWith(root))) {
        continue;
      }
      if (findTruncateCopies(readFileSync(abs, "utf8"), abs).length > 0) hits.push(rel);
    }
    expect(hits).toEqual([]);
  });

  it("recognizes record-helper copies by shape, not by name", () => {
    const copy = (name: string, body: string): string =>
      `export function ${name}(value: unknown): ${body}`;
    const narrowing =
      ' { return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined; }';
    expect(
      findRecordHelperCopies(
        copy("unknownRecord", `Record<string, unknown> | undefined${narrowing}`)
      )
    ).toEqual(["unknownRecord"]);
    expect(
      findRecordHelperCopies(
        'const plain = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);'
      )
    ).toEqual(["plain"]);
    expect(
      findRecordHelperCopies(
        'const orNull = (v: unknown): Record<string, unknown> | null => typeof v === "object" && v !== null ? (v as Record<string, unknown>) : null;'
      )
    ).toEqual(["orNull"]);
    // A reader that parses or delegates is domain code with a record-shaped signature.
    expect(
      findRecordHelperCopies(
        copy(
          "parseObject",
          "Record<string, unknown> | null { try { return JSON.parse(String(value)); } catch { return null; } }"
        )
      )
    ).toEqual([]);
    expect(
      findRecordHelperCopies(
        copy("viaOwner", "Record<string, unknown> { return isRecord(value) ? value : {}; }")
      )
    ).toEqual([]);
  });

  it("recognizes a local truncate in either declaration form", () => {
    expect(
      findTruncateCopies("function truncate(text: string, max: number) { return text; }")
    ).toEqual(["truncate"]);
    expect(findTruncateCopies("const truncate = (text: string) => text;")).toEqual(["truncate"]);
    expect(findTruncateCopies("function truncateOutput(text: string) { return text; }")).toEqual(
      []
    );
    expect(findTruncateCopies('const probe = "function truncate(text) { return text; }";')).toEqual(
      []
    );
  });

  it("normalizes caught errors through unknownErrorMessage / toError, not inline ternaries", () => {
    // Owners: runtime `utils/unknown-error.ts` (cli via `@mokun/runtime`), Tauri `domain/unknown-error.ts`.
    const hits = productFilesBreaking("inlineErrorMessage").filter(
      (file) => !INLINE_ERROR_MESSAGE_OWNERS.has(file)
    );
    // Shrink-only: fix a frozen file and delete its row, or this fails as stale.
    expect(hits).toEqual(INLINE_ERROR_MESSAGE_FROZEN);
  });

  it("recognizes the inline error-message ternary in its formatted shapes", () => {
    const inline = (code: string): boolean => hasInlineErrorMessage(parseSource(code, "probe.ts"));
    expect(inline("error instanceof Error ? error.message : String(error)")).toBe(true);
    expect(inline("e.cause instanceof Error\n  ? e.cause.message\n  : String(e.cause)")).toBe(true);
    expect(inline('error instanceof Error ? error.message : String(error ?? "")')).toBe(true);
    expect(inline('error instanceof Error ? error.message : "read failed"')).toBe(true);
    expect(inline("err instanceof Error ? err.message : fallback")).toBe(true);
    expect(inline("e instanceof Error ? e.message.slice(0, 300) : String(e).slice(0, 300)")).toBe(
      true
    );
    expect(inline("error instanceof Error ? error : new Error(String(error))")).toBe(true);
    expect(inline('error instanceof Error ? error : new Error("aborted")')).toBe(false);
    expect(inline("error instanceof Error ? error.name : typeof error")).toBe(false);
    expect(inline("other instanceof Error ? error.message : String(error)")).toBe(false);
    expect(inline('const note = "error instanceof Error ? error.message : String(error)";')).toBe(
      false
    );
  });

  it("recognizes suppressions by syntax: comments and catch clauses, not strings", () => {
    const parse = (code: string): ts.SourceFile => parseSource(code, "probe.ts");
    expect(hasCatchAny(parse("try { go(); } catch (err: any) { log(err); }"))).toBe(true);
    expect(hasCatchAny(parse("try { go(); } catch (err: unknown) { log(err); }"))).toBe(false);
    expect(hasCatchAny(parse('const note = "catch (err: any)";'))).toBe(false);
    expect(hasTsIgnore(parse("// @ts-ignore\nconst a: number = 'x';"))).toBe(true);
    expect(hasTsIgnore(parse('const note = "use @ts-ignore sparingly";'))).toBe(false);
    expect(
      hasFileWideEslintDisable(parse("/* eslint-disable no-console */\nconsole.log(1);"))
    ).toBe(true);
    expect(
      hasFileWideEslintDisable(parse("// eslint-disable-next-line no-console\nconsole.log(1);"))
    ).toBe(false);
  });
});
