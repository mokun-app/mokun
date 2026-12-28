import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";
import { describe, expect, it } from "vitest";

const src = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

function sources(): string[] {
  return ["lsp", "debugger"].flatMap((folder) =>
    readdirSync(path.join(src, folder))
      .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
      .map((file) => `${folder}/${file}`)
  );
}

function parse(file: string): ts.SourceFile {
  return ts.createSourceFile(
    file,
    readFileSync(path.join(src, file), "utf8"),
    ts.ScriptTarget.Latest,
    true
  );
}

describe("language servers and debug adapters spawn only through the sandbox plan", () => {
  it("imports child_process and calls spawn only in the npm installer", () => {
    const offenders: string[] = [];
    for (const file of sources()) {
      if (file === "lsp/installer.ts") continue;
      const sf = parse(file);
      const visit = (node: ts.Node): void => {
        if (
          ts.isImportDeclaration(node) &&
          node.importClause?.phaseModifier !== ts.SyntaxKind.TypeKeyword &&
          /child_process/.test(node.moduleSpecifier.getText())
        ) {
          offenders.push(`${file}: child_process import`);
        }
        if (
          ts.isCallExpression(node) &&
          /^(spawn|exec|execFile|fork)$/.test(node.expression.getText())
        ) {
          offenders.push(`${file}: ${node.expression.getText()}()`);
        }
        ts.forEachChild(node, visit);
      };
      visit(sf);
    }
    expect(offenders).toEqual([]);
  });

  it("the shared spawn has no branch around the plan", () => {
    const sf = parse("sandbox/spawn-tool-server.ts");
    let body: ts.Block | undefined;
    const find = (node: ts.Node): void => {
      if (ts.isFunctionDeclaration(node) && node.name?.text === "spawnToolServer" && node.body)
        body = node.body;
      ts.forEachChild(node, find);
    };
    find(sf);
    expect(body).toBeDefined();
    const text = body!.getText();
    expect(text).toContain("resolveShellSpawnPlan(");
    expect(text).toContain("!plan.sandboxed");
    const spawnCall = text.indexOf("spawn(plan.argv");
    expect(spawnCall).toBeGreaterThan(text.indexOf("!plan.sandboxed"));
    const conditionals: string[] = [];
    const visit = (node: ts.Node): void => {
      if (ts.isConditionalExpression(node) && /sandboxWorkspace/.test(node.condition.getText())) {
        conditionals.push(node.getText());
      }
      if (ts.isIfStatement(node) && /sandboxWorkspace/.test(node.expression.getText())) {
        conditionals.push(node.getText());
      }
      ts.forEachChild(node, visit);
    };
    visit(body!);
    expect(conditionals).toEqual([]);
  });
});
