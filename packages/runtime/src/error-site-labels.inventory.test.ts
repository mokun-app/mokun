/**
 * A suppressed-error site names the module it is in: the label passed to `noteSuppressedError`
 * starts with the file's own base name (`history-writes.append`, or the bare base name when the
 * file has one site). A diagnostic line then leads to the file without a search.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { findWorkspaceFiles } from "./workspace/workspace-scan-utils.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const PRODUCT_DIRECTORIES = ["packages/runtime/src", "packages/host/src", "packages/core/src"];

/** The part of a site label that names its module: everything before the first `.` or `:`. */
function labelModule(label: string): string {
  const cut = label.search(/[.:]/);
  return cut < 0 ? label : label.slice(0, cut);
}

/** `file:line label` for every literal site label whose module part is not the file's base name. */
function foreignSiteLabels(file: string, source: string): string[] {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const base = path.basename(file).replace(/\.tsx?$/, "");
  const hits: string[] = [];
  function visit(node: ts.Node): void {
    const site =
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "noteSuppressedError"
        ? node.arguments[0]
        : undefined;
    if (site && ts.isStringLiteralLike(site) && labelModule(site.text) !== base) {
      const line = tree.getLineAndCharacterOfPosition(site.getStart(tree)).line + 1;
      hits.push(`${file}:${line} ${site.text}`);
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return hits;
}

async function productSources(): Promise<Array<{ file: string; source: string }>> {
  const sources: Array<{ file: string; source: string }> = [];
  for (const directory of PRODUCT_DIRECTORIES) {
    const files = await findWorkspaceFiles({
      workspaceRoot: path.join(ROOT, directory),
      limit: Number.MAX_SAFE_INTEGER,
      filePattern: /\.tsx?$/
    });
    for (const relative of files) {
      if (/\.(test|d|generated)\.tsx?$/.test(relative) || relative.includes("test-support")) {
        continue;
      }
      const file = path.posix.join(directory, relative);
      sources.push({ file, source: readFileSync(path.join(ROOT, file), "utf8") });
    }
  }
  return sources;
}

describe("suppressed-error site labels", () => {
  it("name the module they are in", async () => {
    const sources = await productSources();
    expect(sources.length).toBeGreaterThan(1000);
    expect(sources.flatMap(({ file, source }) => foreignSiteLabels(file, source))).toEqual([]);
  });

  it("flags a label that names another module", () => {
    const source = [
      'noteSuppressedError("history-manager.append", error);',
      'noteSuppressedError("history-writes.append", error, "probe");',
      'noteSuppressedError("history-writes", error);',
      'noteSuppressedError("history-writes:flush", error);',
      "noteSuppressedError(`${site}.read`, error);"
    ].join("\n");
    expect(foreignSiteLabels("agent/history-writes.ts", source)).toEqual([
      "agent/history-writes.ts:1 history-manager.append"
    ]);
  });
});
