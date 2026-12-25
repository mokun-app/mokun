/**
 * A leftover localhost must not be the sole serving input.
 *
 * `resolveServingClass` is URL + registry id, never a leftover settings URL
 * without `resolveLiveProviderContext`. New call sites must go through that
 * helper (or the already-resolved live facts it returns).
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { REPO_ROOT, listProductTsFiles } from "../../../../scripts/release/product-source-scan.mjs";

/** Modules (by base name) that may call `resolveServingClass` directly. */
const ALLOWED_RESOLVE_SERVING = new Set(["greenfield-task-detection.ts", "serving-class.ts"]);

/** Tool prepare needs no serving identity; `TaskHarnessContext` is owned by the loop. */
const PREPARE_PATH_FILES = new Set(["agent-controller.ts", "agent-controller-tool-surface.ts"]);

/** Names a source calls (bare or as a property) or imports, so an aliased import is still seen. */
function usedNames(fileName: string, source: string): Set<string> {
  const tree = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true);
  const names = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      if (ts.isIdentifier(callee)) names.add(callee.text);
      else if (ts.isPropertyAccessExpression(callee)) names.add(callee.name.text);
    } else if (ts.isImportSpecifier(node)) {
      names.add((node.propertyName ?? node.name).text);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return names;
}

const RESTRICTED_CALLS = ["resolveServingClass", "detectTaskHarnessContext"];

describe("serving identity inventory", () => {
  const runtimeFiles = listProductTsFiles().filter((file) =>
    file.split(path.sep).join("/").includes("packages/runtime/src/")
  );
  const calls = new Map(
    runtimeFiles.map((file) => {
      const source = readFileSync(file, "utf8");
      const mentions = RESTRICTED_CALLS.some((name) => source.includes(name));
      return [file, mentions ? usedNames(file, source) : new Set<string>()] as const;
    })
  );

  it("keeps resolveServingClass behind live provider facts", () => {
    const hits = runtimeFiles
      .filter((file) => calls.get(file)?.has("resolveServingClass"))
      .filter((file) => !ALLOWED_RESOLVE_SERVING.has(path.basename(file)))
      .map((file) => path.relative(REPO_ROOT, file));
    expect(hits).toEqual([]);
  });

  it("agent-controller prepare path does not re-classify serving class or task shape", () => {
    const prepareFiles = runtimeFiles.filter((file) => PREPARE_PATH_FILES.has(path.basename(file)));
    expect(prepareFiles.length).toBe(PREPARE_PATH_FILES.size);
    for (const file of prepareFiles) {
      for (const name of RESTRICTED_CALLS) {
        expect(calls.get(file)?.has(name), `${path.basename(file)} calls ${name}`).toBe(false);
      }
    }
  });

  it("finds calls and aliased imports", () => {
    const names = usedNames(
      "a.ts",
      'import { resolveServingClass as classify } from "./x.js"; const b = mod.detectTaskHarnessContext(y);'
    );
    expect([...names].sort()).toEqual(["detectTaskHarnessContext", "resolveServingClass"]);
    expect(usedNames("a.ts", "// resolveServingClass(x)\nconst c = 1;").size).toBe(0);
  });
});
