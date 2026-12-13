/**
 * Ratchet for the assistant-self-intent plane: an orchestrator phase never
 * calls a phrase detector (`looksLike*` / `mentions*`) exported by the
 * final-turn policy modules. The model's own words are read through structure
 * only; `final-turn-gates.test.ts` (quoted tool-call markup) and
 * `tool-surface.test.ts` (quoted tool names) pin that behavior.
 */

import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const AGENT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)));

const ACTION_POLICY_MODULES = new Set([
  "orchestrator/final-turn-gate-context.ts",
  "orchestrator/final-turn-gates.ts",
  "orchestrator/answer-commit-policy.ts",
  "orchestrator/web-collection-policy.ts"
]);

const ACTION_DETECTOR_NAME = /^(?:looksLike|mentions)/;

interface ActionCallSite {
  relPath: string;
  exportedName: string;
  line: number;
}

function* walkTypeScriptFiles(directory: string): Generator<string> {
  for (const entry of readdirSync(directory)) {
    const fullPath = path.join(directory, entry);
    if (statSync(fullPath).isDirectory()) yield* walkTypeScriptFiles(fullPath);
    else if (fullPath.endsWith(".ts")) yield fullPath;
  }
}

function policyOwnerForImport(importerPath: string, specifier: string): string | null {
  const resolved = path.resolve(path.dirname(importerPath), specifier).replace(/\.js$/, ".ts");
  const relPath = path.relative(AGENT_ROOT, resolved).split(path.sep).join("/");
  return ACTION_POLICY_MODULES.has(relPath) ? relPath : null;
}

function actionPolicyCallSites(source: string, importerPath: string): ActionCallSite[] {
  const tree = ts.createSourceFile(importerPath, source, ts.ScriptTarget.Latest, true);
  const namedImports = new Map<string, { owner: string; exportedName: string }>();
  const namespaceImports = new Map<string, string>();

  for (const statement of tree.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) {
      continue;
    }
    const owner = policyOwnerForImport(importerPath, statement.moduleSpecifier.text);
    const importClause = statement.importClause;
    if (!owner || !importClause || importClause.isTypeOnly) continue;
    const bindings = importClause.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) {
      namespaceImports.set(bindings.name.text, owner);
    } else if (bindings && ts.isNamedImports(bindings)) {
      for (const element of bindings.elements) {
        const exportedName = element.propertyName?.text ?? element.name.text;
        if (ACTION_DETECTOR_NAME.test(exportedName)) {
          namedImports.set(element.name.text, { owner, exportedName });
        }
      }
    }
  }

  const importedDetectorForExpression = (
    expression: ts.Expression
  ): { owner: string; exportedName: string } | undefined => {
    if (ts.isIdentifier(expression)) return namedImports.get(expression.text);
    if (ts.isPropertyAccessExpression(expression) && ts.isIdentifier(expression.expression)) {
      const owner = namespaceImports.get(expression.expression.text);
      return owner ? { owner, exportedName: expression.name.text } : undefined;
    }
    if (
      ts.isElementAccessExpression(expression) &&
      ts.isIdentifier(expression.expression) &&
      expression.argumentExpression &&
      ts.isStringLiteralLike(expression.argumentExpression)
    ) {
      const owner = namespaceImports.get(expression.expression.text);
      return owner ? { owner, exportedName: expression.argumentExpression.text } : undefined;
    }
    return undefined;
  };

  // Follow ordinary local aliases too (`const detector = importedDetector`)
  // so a phase cannot evade the import/call-site ratchet with one rename.
  function collectAliases(node: ts.Node): void {
    if (ts.isVariableDeclaration(node) && node.initializer) {
      if (ts.isIdentifier(node.name)) {
        if (ts.isIdentifier(node.initializer) && namespaceImports.has(node.initializer.text)) {
          namespaceImports.set(node.name.text, namespaceImports.get(node.initializer.text)!);
        } else {
          const imported = importedDetectorForExpression(node.initializer);
          if (imported) namedImports.set(node.name.text, imported);
        }
      } else if (
        ts.isObjectBindingPattern(node.name) &&
        ts.isIdentifier(node.initializer) &&
        namespaceImports.has(node.initializer.text)
      ) {
        const owner = namespaceImports.get(node.initializer.text)!;
        for (const element of node.name.elements) {
          const bindingName = element.name;
          const exportedName = element.propertyName ?? bindingName;
          if (
            (ts.isIdentifier(exportedName) || ts.isStringLiteralLike(exportedName)) &&
            ACTION_DETECTOR_NAME.test(exportedName.text)
          ) {
            namedImports.set(bindingName.getText(tree), { owner, exportedName: exportedName.text });
          }
        }
      }
    }
    ts.forEachChild(node, collectAliases);
  }
  collectAliases(tree);

  const callSites: ActionCallSite[] = [];
  const recordCall = (exportedName: string, node: ts.Node): void => {
    if (!ACTION_DETECTOR_NAME.test(exportedName)) return;
    const { line } = tree.getLineAndCharacterOfPosition(node.getStart(tree));
    callSites.push({
      relPath: path.relative(AGENT_ROOT, importerPath).split(path.sep).join("/"),
      exportedName,
      line: line + 1
    });
  };

  function visit(node: ts.Node): void {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      if (ts.isIdentifier(callee)) {
        const imported = namedImports.get(callee.text);
        if (imported) recordCall(imported.exportedName, node);
      } else if (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression)) {
        if (namespaceImports.has(callee.expression.text)) recordCall(callee.name.text, node);
      } else if (
        ts.isElementAccessExpression(callee) &&
        ts.isIdentifier(callee.expression) &&
        callee.argumentExpression &&
        ts.isStringLiteralLike(callee.argumentExpression)
      ) {
        if (namespaceImports.has(callee.expression.text)) {
          recordCall(callee.argumentExpression.text, node);
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return callSites;
}

describe("assistant-action call-site ratchet", () => {
  it("calls no phrase detector of the final-turn policy modules", () => {
    const phasesRoot = path.join(AGENT_ROOT, "orchestrator", "phases");
    const offenders = [...walkTypeScriptFiles(phasesRoot)].flatMap((file) =>
      actionPolicyCallSites(readFileSync(file, "utf8"), file)
    );
    expect(offenders).toEqual([]);
  });

  it("catches raw detector calls through aliased and namespace imports", () => {
    const importerPath = path.join(AGENT_ROOT, "orchestrator", "phases", "fixture.ts");
    const source = [
      'import { looksLikeBlockingUserQuestion as classify } from "../web-collection-policy.js";',
      'import * as userPolicy from "../web-collection-policy.js";',
      "const classifyAlias = classify;",
      "const policyAlias = userPolicy;",
      "const detectorAlias = userPolicy.looksLikeBlockingUserQuestion;",
      "const { looksLikeBlockingUserQuestion: destructuredAlias } = userPolicy;",
      "classify(content);",
      "userPolicy.looksLikeBlockingUserQuestion(content);",
      "classifyAlias(content);",
      "policyAlias.looksLikeBlockingUserQuestion(content);",
      "detectorAlias(content);",
      "destructuredAlias(content);"
    ].join("\n");
    expect(actionPolicyCallSites(source, importerPath).map((site) => site.exportedName)).toEqual([
      "looksLikeBlockingUserQuestion",
      "looksLikeBlockingUserQuestion",
      "looksLikeBlockingUserQuestion",
      "looksLikeBlockingUserQuestion",
      "looksLikeBlockingUserQuestion",
      "looksLikeBlockingUserQuestion"
    ]);
  });

  it("accepts structural helpers from the policy modules (no phrase detectors are left)", () => {
    const importerPath = path.join(AGENT_ROOT, "orchestrator", "phases", "fixture.ts");
    const source = [
      'import { shouldRedirectWebCollectionDetour as decide } from "../web-collection-policy.js";',
      'import * as webPolicy from "../web-collection-policy.js";',
      "decide(input);",
      "webPolicy.historyIncludesWebCollectionExecution(history);"
    ].join("\n");
    expect(actionPolicyCallSites(source, importerPath)).toEqual([]);
  });
});
