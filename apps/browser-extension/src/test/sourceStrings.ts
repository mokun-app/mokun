import { readFileSync } from "node:fs";
import ts from "typescript";

// The string literals that are direct children of the matching nodes of a source file: the
// names that a module lists, which no call can enumerate.
export function stringsIn(file: string, matches: (node: ts.Node) => boolean): string[] {
  const text = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (matches(node))
      ts.forEachChild(node, (child) => {
        if (ts.isStringLiteral(child)) found.push(child.text);
      });
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true));
  return found;
}
