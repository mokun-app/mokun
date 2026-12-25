/**
 * A tool that fetches a URL a model chose dials through the public-only
 * dispatcher (`safeFetch`): a bare `fetch(<variable>)` under tools/ resolves
 * the name on its own and can be rebound to loopback or cloud metadata.
 * Calls on a fixed URL are fine; anything else needs a reviewed entry here.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

const TOOLS_DIR = path.dirname(new URL(import.meta.url).pathname);

/** `file` → why a bare fetch on a non-constant URL is safe there. */
const REVIEWED: Record<string, string> = {
  "web/web-search-ssrf.ts": "safeFetch itself: passes publicOnlyDispatcher on every hop",
  "web/web-search-backends.ts": "search backend hosts are fixed; only the query string varies",
  "workspace/workspace-web-smoke.ts":
    "the ephemeral static server this process just started on loopback",
  "definitions/handlers/shell/shell-readiness-wait.ts":
    "readiness probe: manual redirect, only whether something answered is read back",
  "browser-verify/render-network.ts":
    "replays a request of the page under verification, whose URL validateBrowserVerifyUrl admitted",
  "browser-pane/browser-pane-ad-block-lists.ts": "filter-list URLs come from the bundled catalog",
  "document/office-pack.ts": "download URL comes from the bundled pack manifest",
  "definitions/handlers/web-donsetch-install.ts": "release URL comes from the pinned manifest"
};

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.ts$/.test(entry.name) && !/\.test\.ts$/.test(entry.name) ? [full] : [];
  });
}

function bareFetchesOnVariableUrls(file: string): number[] {
  const tree = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const lines: number[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      ["fetch", "fetchImpl"].includes(node.expression.text)
    ) {
      const first = node.arguments[0];
      const constant =
        first !== undefined &&
        (ts.isStringLiteralLike(first) ||
          (ts.isTemplateExpression(first) && first.templateSpans.length === 0));
      if (!constant) lines.push(tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return lines;
}

describe("outbound fetch inventory", () => {
  it("every bare fetch on a non-constant URL under tools/, sandbox/ and workspace/ is reviewed", () => {
    const scanned = [
      TOOLS_DIR,
      path.join(TOOLS_DIR, "../sandbox"),
      path.join(TOOLS_DIR, "../workspace")
    ];
    const offenders = scanned
      .flatMap(sourceFiles)
      .map((file) => [path.relative(TOOLS_DIR, file), bareFetchesOnVariableUrls(file)] as const)
      .filter(([file, lines]) => lines.length > 0 && !(file in REVIEWED))
      .map(([file, lines]) => `${file}:${lines.join(",")}`);
    expect(offenders).toEqual([]);
  });

  it("lists no file that no longer fetches", () => {
    const stale = Object.keys(REVIEWED).filter(
      (file) => bareFetchesOnVariableUrls(path.join(TOOLS_DIR, file)).length === 0
    );
    expect(stale).toEqual([]);
  });

  it("safeFetch passes the public-only dispatcher", () => {
    const source = readFileSync(path.join(TOOLS_DIR, "web/web-search-ssrf.ts"), "utf8");
    expect(source).toContain("dispatcher: publicOnlyDispatcher()");
  });
});
