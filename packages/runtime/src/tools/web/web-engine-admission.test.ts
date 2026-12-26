/**
 * A rendering engine loads its page on its own connection, so every function that
 * launches one admits the URL first (`admitEngineUrl`). Matched on the TypeScript AST.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";

const lookupMock = vi.hoisted(() => vi.fn());
vi.mock("node:dns/promises", () => ({ lookup: lookupMock }));

import { admitEngineUrl } from "./web-search-ssrf.js";

const ENGINE_FILES = [
  path.join(import.meta.dirname, "web-donsetch.ts"),
  path.join(import.meta.dirname, "..", "definitions", "handlers", "web-crawl4ai.ts")
];
const LAUNCHERS = new Set(["execFile", "execFileLearned", "spawn"]);

function launchersWithoutAdmission(file: string): string[] {
  const sf = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const out: string[] = [];
  const callees = (node: ts.Node): Set<string> => {
    const names = new Set<string>();
    const walk = (n: ts.Node): void => {
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) names.add(n.expression.text);
      ts.forEachChild(n, walk);
    };
    walk(node);
    return names;
  };
  for (const statement of sf.statements) {
    if (!ts.isFunctionDeclaration(statement) || !statement.body || !statement.name) continue;
    const called = callees(statement.body);
    if ([...LAUNCHERS].some((name) => called.has(name)) && !called.has("admitEngineUrl")) {
      out.push(`${path.basename(file)}:${statement.name.text}`);
    }
  }
  return out;
}

describe("engine invocations pass through admitEngineUrl", () => {
  it("every function that launches an engine admits its URL first", () => {
    const launching = ENGINE_FILES.flatMap(launchersWithoutAdmission);
    // The donsetch search backend takes a query, not a page, and lives in its own file.
    expect(launching).toEqual([]);
  });
});

describe("admitEngineUrl", () => {
  afterEach(() => lookupMock.mockReset());
  const allow = () => undefined;

  it("refuses a public name that resolves to a private or loopback address", async () => {
    for (const address of ["127.0.0.1", "192.168.1.5", "169.254.169.254"]) {
      lookupMock.mockResolvedValue([{ address, family: 4 }]);
      expect(await admitEngineUrl("https://rebind.example/", allow)).toMatch(
        /blocked|not allowed/i
      );
    }
  });

  it("refuses when any one of several answers is blocked", async () => {
    lookupMock.mockResolvedValue([
      { address: "93.184.216.34", family: 4 },
      { address: "10.0.0.7", family: 4 }
    ]);
    expect(await admitEngineUrl("https://mixed.example/", allow)).toBeDefined();
  });

  it("refuses a name that does not resolve", async () => {
    lookupMock.mockRejectedValue(
      Object.assign(new Error("queryA ENOTFOUND"), { code: "ENOTFOUND" })
    );
    expect(await admitEngineUrl("https://gone.example/", allow)).toMatch(/could not be resolved/);
  });

  it("admits a public name unless the call's rule refuses the page", async () => {
    lookupMock.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
    expect(await admitEngineUrl("https://ok.example/", allow)).toBeUndefined();
    expect(await admitEngineUrl("https://ok.example/", () => "Denied by rule.")).toBe(
      "Denied by rule."
    );
  });
});
