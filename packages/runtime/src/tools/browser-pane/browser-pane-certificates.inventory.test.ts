/**
 * Only the user may accept an untrusted certificate: the exception is granted
 * by `BrowserPaneCertificates.proceed`, reached through the host's
 * `proceedCertificate`, and the only caller outside the pane is the IPC
 * processor of the user's own `browserPaneNavigate`. No agent tool, tool
 * handler or other pane module calls either.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const RUNTIME_SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

/** The files that may call the exception grant, relative to the runtime source root. */
const OWNERS = ["tools/browser-pane/browser-pane-host.ts", "ipc/processors/workbench-processor.ts"];

function productFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) return productFiles(abs);
    return entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts") ? [abs] : [];
  });
}

/** Calls of `proceedCertificate(…)` and `certificates.proceed(…)` in `source`. */
function grantCalls(file: string, source: string): number[] {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const lines: number[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const callee = node.expression;
      const receiver = ts.isPropertyAccessExpression(callee.expression)
        ? callee.expression.name.text
        : "";
      if (
        callee.name.text === "proceedCertificate" ||
        (callee.name.text === "proceed" && receiver === "certificates")
      ) {
        lines.push(tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return lines;
}

describe("certificate exceptions", () => {
  it("finds a grant through the host or through the certificates object", () => {
    const source =
      "host.proceedCertificate();\nthis.guard.certificates.proceed(page);\nother.proceed(1);";
    expect(grantCalls("x.ts", source)).toEqual([1, 2]);
  });

  it("are granted only by the host and the user's IPC path", () => {
    const callers = productFiles(RUNTIME_SRC)
      .filter((file) => grantCalls(file, readFileSync(file, "utf8")).length > 0)
      .map((file) => path.relative(RUNTIME_SRC, file).split(path.sep).join("/"))
      .sort();
    expect(callers).toEqual([...OWNERS].sort());
  });
});
