/**
 * Every Playwright browser context opened by runtime source goes through a
 * network wall: a context that follows redirects or sockets unguarded lets a
 * public page read private-network or metadata content back. Opening sites are
 * listed with the wall each one stands behind; a new one needs a reviewed entry.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { findWorkspaceFiles } from "./tools/workspace/workspace-scan-utils.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const OPENERS = new Set(["newContext", "launchPersistentContext"]);

/** Context opener -> the wall (a call that must appear in the same file) and why. */
const OPENERS_ALLOWED: Record<string, { wall: string; why: string }> = {
  "packages/runtime/src/tools/browser-verify/verify-session.ts": {
    wall: "installVerifyNetworkGuard",
    why: "verify routes every request, redirect hop and WebSocket through the pane guard"
  },
  "packages/runtime/src/tools/browser-pane/browser-pane-context.ts": {
    wall: "guard?.install",
    why: "the pane installs its own network guard on the context it opens"
  },
  "packages/runtime/src/tools/browser-pane/browser-pane-favicons.ts": {
    wall: "routeWebSocket",
    why: "the favicon rasterizer's scratch context aborts every request and closes sockets"
  },
  "packages/runtime/src/tools/browser-verify/render-page.ts": {
    wall: "routeWebSocket",
    why: "page rendering aborts every request it does not serve itself and closes sockets"
  }
};

function opensContext(source: string): boolean {
  const file = ts.createSourceFile("f.ts", source, ts.ScriptTarget.Latest, true);
  let found = false;
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      OPENERS.has(node.expression.name.text)
    ) {
      found = true;
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

describe("browser context openers", () => {
  it("only reviewed sites open a context, each behind its network wall", async () => {
    const root = path.join(ROOT, "packages/runtime/src");
    const found = await findWorkspaceFiles({
      workspaceRoot: root,
      limit: Number.MAX_SAFE_INTEGER,
      filePattern: /\.ts$/
    });
    const files = found
      .filter((file) => !file.endsWith(".test.ts") && !file.endsWith(".d.ts"))
      .map((file) => path.join("packages/runtime/src", file));
    const openers: string[] = [];
    for (const file of files) {
      const rel = path.relative(ROOT, path.resolve(ROOT, file)).split(path.sep).join("/");
      const source = readFileSync(path.resolve(ROOT, file), "utf8");
      if (!opensContext(source)) continue;
      openers.push(rel);
      const allowed = OPENERS_ALLOWED[rel];
      expect(
        allowed,
        `${rel} opens a browser context without a reviewed network wall`
      ).toBeDefined();
      expect(source, `${rel} must call ${allowed?.wall}`).toContain(allowed!.wall);
    }
    expect(openers.sort()).toEqual(Object.keys(OPENERS_ALLOWED).sort());
  });
});
