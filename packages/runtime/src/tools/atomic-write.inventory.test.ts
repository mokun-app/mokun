/**
 * `utils/atomic-write.ts` owns temp-file-then-rename file replacement: it keeps
 * the target's permission bits, follows a symlink to the real file and removes
 * its temp file on failure. A tool that renames its own `.tmp` file over a
 * target forfeits all three, so it goes through the owner instead.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const TOOLS_DIR = path.dirname(fileURLToPath(import.meta.url));
function productFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) return productFiles(abs);
    return entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts") ? [abs] : [];
  });
}

const TEMP_SUFFIX = /\.tmp\b/;

function isRenameCall(node: ts.CallExpression): boolean {
  const callee = node.expression;
  const name = ts.isPropertyAccessExpression(callee)
    ? callee.name.text
    : ts.isIdentifier(callee)
      ? callee.text
      : "";
  return name === "rename" || name === "renameSync";
}

/** Rename calls in `source` whose source path is a `.tmp` literal or a const built from one. */
function renamesOfTempFiles(file: string, source: string): string[] {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const declared = new Map<string, string>();
  const calls: ts.CallExpression[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      declared.set(node.name.text, node.initializer.getText(tree));
    }
    if (ts.isCallExpression(node) && isRenameCall(node) && node.arguments.length >= 2) {
      calls.push(node);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return calls
    .filter((call) => {
      const from = call.arguments[0]!;
      const text = ts.isIdentifier(from) ? (declared.get(from.text) ?? "") : from.getText(tree);
      return TEMP_SUFFIX.test(text);
    })
    .map((call) => `${file}:${tree.getLineAndCharacterOfPosition(call.getStart(tree)).line + 1}`);
}

describe("atomic file replacement", () => {
  it("finds a rename of a .tmp file, directly or through a const", () => {
    const source = [
      "const tmp = `${file}.tmp`;",
      "await rename(tmp, file);",
      "fs.renameSync(`${file}.1.tmp`, file);",
      "await rename(staging, final);"
    ].join("\n");
    expect(renamesOfTempFiles("x.ts", source)).toEqual(["x.ts:2", "x.ts:3"]);
  });

  it("keeps hand-rolled temp+rename out of tools/, sandbox/ and workspace/ (use writeFileAtomic / writeFileAtomicAsync)", () => {
    const scanned = [
      TOOLS_DIR,
      path.join(TOOLS_DIR, "../sandbox"),
      path.join(TOOLS_DIR, "../workspace")
    ];
    const hits = scanned
      .flatMap(productFiles)
      .flatMap((file) => renamesOfTempFiles(file, readFileSync(file, "utf8")));
    expect(hits.map((hit) => path.relative(TOOLS_DIR, hit))).toEqual([]);
  });
});
