/**
 * Grant plane inventory:
 *  (a) every tool handler that resolves or validates a model path gets its
 *      roots from `sandbox-roots.ts` — named exemptions only;
 *  (b) grant origins are the fixed enum (see sandbox-roots.test.ts);
 *  (c) read-only roots never reach a write validator.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import {
  allNodes,
  calls,
  importSpecifiers,
  lineOf,
  parseSource,
  propertyKeyName
} from "../../../../../../scripts/release/source-ast.mjs";

const HANDLERS_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFINITIONS_DIR = path.dirname(HANDLERS_DIR);

const PATH_RESOLVERS = new Set([
  "validateSandbox",
  "validateWriteTarget",
  "resolveWorkspaceToolAbsPath"
]);
const READ_ROOT_NAMES = new Set([
  "resolveReadSandboxRoots",
  "readOnlyRoots",
  "resolveReadOnlySandboxRoots"
]);

/** Handlers that resolve paths without grants, and why. */
const EXEMPT: Record<string, string> = {
  "tool-write-aftermath.ts":
    "resolves the paths a finished write reports, after its handler validated them; no roots are chosen here",
  "workspace-read-views.ts":
    "skeleton / symbol / excerpt views of paths the dispatcher already mapped; roots are the caller's readOnlyRoots and working folder",
  "lsp-nav-tool-handlers.ts": "code navigation — scopes a workspace-relative symbol search",
  "navigate-tool-handler.ts":
    "code navigation — diagnostics mode checks one workspace-relative source file (the post-edit checker runs against the workspace root)",
  "web-collect-records.ts":
    "web collection output lands in the workspace (chat session) root, never a user folder",
  "web-download-handler.ts":
    "downloads land in the workspace (chat session) root, never a user folder",
  "project-knowledge-tool-handlers.ts":
    "citation fileLinks only (index paths are already absolute)",
  "workspace-document-read.ts":
    "validates with the read roots workspace-read-tool-handlers resolves via resolveReadSandboxRoots"
};

function sources(dir: string): Array<{ name: string; sf: ts.SourceFile }> {
  return readdirSync(dir)
    .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
    .map((name) => ({
      name,
      sf: parseSource(readFileSync(path.join(dir, name), "utf8"), name)
    }));
}

function resolvesModelPaths(sf: ts.SourceFile): boolean {
  return calls(sf).some((call) => call.name !== undefined && PATH_RESOLVERS.has(call.name));
}

function importsSandboxRoots(sf: ts.SourceFile): boolean {
  return importSpecifiers(sf).some(({ specifier }) => specifier === "../../sandbox-roots.js");
}

function mentionsReadRoots(node: ts.Node): boolean {
  let found = false;
  const visit = (inner: ts.Node): void => {
    if (ts.isIdentifier(inner) && READ_ROOT_NAMES.has(inner.text)) found = true;
    ts.forEachChild(inner, visit);
  };
  visit(node);
  return found;
}

/** Write validators (`validateWriteTarget(…)` calls, `{ access: "write", … }` literals) handed read roots. */
function writeValidatorsGivenReadRoots(sf: ts.SourceFile): number[] {
  const offenders = calls(sf, "validateWriteTarget")
    .filter(({ node }) => node.arguments.some(mentionsReadRoots))
    .map(({ node }) => lineOf(sf, node));
  for (const node of allNodes(sf)) {
    if (!ts.isObjectLiteralExpression(node)) continue;
    const writes = node.properties.some(
      (property) =>
        ts.isPropertyAssignment(property) &&
        propertyKeyName(property.name) === "access" &&
        ts.isStringLiteralLike(property.initializer) &&
        property.initializer.text === "write"
    );
    if (writes && mentionsReadRoots(node)) offenders.push(lineOf(sf, node));
  }
  return offenders;
}

describe("grant plane inventory", () => {
  it("(a) handlers that resolve model paths take their roots from sandbox-roots.ts", () => {
    const offenders = sources(HANDLERS_DIR)
      .filter(({ name, sf }) => resolvesModelPaths(sf) && !(name in EXEMPT))
      .filter(({ sf }) => !importsSandboxRoots(sf))
      .map(({ name }) => name);
    expect(offenders).toEqual([]);
  });

  it("exemptions stay real (an exempt file that no longer resolves paths is removed)", () => {
    const byName = new Map(sources(HANDLERS_DIR).map((entry) => [entry.name, entry.sf]));
    for (const name of Object.keys(EXEMPT)) {
      expect(byName.has(name), name).toBe(true);
    }
  });

  it("(c) no write validator is handed read roots", () => {
    const offenders: string[] = [];
    for (const dir of [HANDLERS_DIR, DEFINITIONS_DIR]) {
      for (const { name, sf } of sources(dir)) {
        for (const line of writeValidatorsGivenReadRoots(sf)) offenders.push(`${name}:${line}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("recognizes a write validator handed read roots, and a read-root mention in a comment", () => {
    const parse = (text: string): ts.SourceFile => parseSource(text, "probe.ts");
    expect(
      writeValidatorsGivenReadRoots(
        parse("validateWriteTarget(path, resolveReadSandboxRoots(deps));")
      )
    ).toEqual([1]);
    expect(
      writeValidatorsGivenReadRoots(parse('check({ access: "write", roots: readOnlyRoots });'))
    ).toEqual([1]);
    expect(
      writeValidatorsGivenReadRoots(
        parse("// validateWriteTarget(p, readOnlyRoots)\nvalidateWriteTarget(p, writeRoots);")
      )
    ).toEqual([]);
    expect(resolvesModelPaths(parse("validateSandbox(p, roots);"))).toBe(true);
    expect(resolvesModelPaths(parse("// validateSandbox(p, roots);"))).toBe(false);
  });
});
