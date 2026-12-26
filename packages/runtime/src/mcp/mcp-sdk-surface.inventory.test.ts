/**
 * Completeness pin: Mokun's MCP plane is v2 packages only.
 * A leftover v1 SDK import or `mcp-v2/` path is a parallel stack.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { extractComments } from "../../../../scripts/release/product-source-scan.mjs";
import {
  allNodes,
  calls,
  importSpecifiers,
  newExpressions,
  parseSource,
  propertyKeyName,
  stringLiterals
} from "../../../../scripts/release/source-ast.mjs";
import { stdioEraKey, stdioEraPrior } from "./mcp-capabilities.js";

const RUNTIME_SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const V1_SDK = /^@modelcontextprotocol\/sdk(?:\/|$)/;

/** `connect(transport, { …, prior })`: the era verdict decides, not a probe. */
function hasPrior(call: ts.CallExpression): boolean {
  return call.arguments.some(
    (argument) =>
      ts.isObjectLiteralExpression(argument) &&
      argument.properties.some(
        (property) =>
          (ts.isPropertyAssignment(property) || ts.isShorthandPropertyAssignment(property)) &&
          propertyKeyName(property.name) === "prior"
      )
  );
}

function parseCall(code: string): ts.CallExpression {
  return calls(parseSource(code, "probe.ts"))[0]!.node;
}

function parseFile(abs: string): ts.SourceFile {
  return parseSource(readFileSync(abs, "utf8"), abs);
}

function walkSource(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist") continue;
    const abs = path.join(dir, name);
    const st = statSync(abs);
    if (st.isDirectory()) {
      walkSource(abs, out);
      continue;
    }
    if (/\.(ts|mjs|js)$/.test(name) && !name.endsWith(".d.ts")) out.push(abs);
  }
  return out;
}

describe("MCP SDK surface inventory", () => {
  it("runtime src does not import the v1 SDK package", () => {
    const hits: string[] = [];
    for (const abs of walkSource(RUNTIME_SRC)) {
      if (importSpecifiers(parseFile(abs)).some(({ specifier }) => V1_SDK.test(specifier))) {
        hits.push(path.relative(RUNTIME_SRC, abs));
      }
    }
    expect(hits).toEqual([]);
  });

  it("constructs the SDK Client only in createMcpClient", () => {
    const hits: string[] = [];
    for (const abs of walkSource(RUNTIME_SRC)) {
      const rel = path.relative(RUNTIME_SRC, abs);
      if (rel === "mcp/mcp-capabilities.ts") continue;
      // Tests may drive a Mokun-served MCP server with the SDK client; the
      // pin is about the production client surface.
      if (rel.endsWith(".test.ts")) continue;
      if (newExpressions(parseFile(abs), "Client").length > 0) hits.push(rel);
    }
    expect(hits).toEqual([]);
  });

  it("connects stdio MCP with an era prior so no sibling discover probe is spawned", () => {
    // An unknown launch opens on the legacy verdict; only a server that refused
    // `initialize` is probed (`refusesLegacyHandshake`), and then remembered.
    expect(stdioEraPrior(stdioEraKey({ command: "never-launched", args: [] }))).toEqual({
      kind: "legacy"
    });
    const connects = calls(parseFile(path.join(RUNTIME_SRC, "mcp/stdio-client.ts")), "connect");
    expect(connects.filter(({ node }) => hasPrior(node)).length).toBeGreaterThan(0);
    expect(hasPrior(parseCall("client.connect(t, { ...opts, prior });"))).toBe(true);
    expect(hasPrior(parseCall("client.connect(t, { ...opts });"))).toBe(false);
  });

  it("GUI lifecycle does not wire sampling", () => {
    const lifecycle = parseFile(path.join(RUNTIME_SRC, "../../host/src/gui/mcp-lifecycle.ts"));
    const wired = allNodes(lifecycle).filter(
      (node) =>
        (ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) &&
        node.name.getText(lifecycle) === "sampling"
    );
    expect(wired).toEqual([]);
  });

  it("does not wrap stdio MCP in the OS shell sandbox", () => {
    const hits: string[] = [];
    for (const abs of walkSource(path.join(RUNTIME_SRC, "mcp"))) {
      const rel = path.relative(RUNTIME_SRC, abs);
      if (rel.endsWith(".test.ts")) continue;
      const sf = parseFile(abs);
      const sandboxed =
        allNodes(sf).some(
          (node) => ts.isIdentifier(node) && node.text === "resolveShellSpawnPlan"
        ) ||
        importSpecifiers(sf).some(({ specifier }) => /(^|\/)sandbox\/(?!shell\/)/.test(specifier));
      if (sandboxed) hits.push(rel);
    }
    expect(hits).toEqual([]);
  });

  it("does not mint mcp-v2/ or leave v1-soak TODOs", () => {
    const hits: string[] = [];
    for (const abs of walkSource(RUNTIME_SRC)) {
      const rel = path.relative(RUNTIME_SRC, abs);
      if (rel === "mcp/mcp-sdk-surface.inventory.test.ts") continue;
      const source = readFileSync(abs, "utf8");
      // Parsing the whole runtime outlasts the test timeout on a busy machine.
      if (!source.includes("mcp-v2/") && !source.includes("TODO(mcp-v1-soak)")) continue;
      const sf = parseSource(source, abs);
      const mintsPath = stringLiterals(sf).some(({ text }) => text.includes("mcp-v2/"));
      const leavesTodo = extractComments(sf).some(({ text }) => text.includes("TODO(mcp-v1-soak)"));
      if (mintsPath || leavesTodo) hits.push(rel);
    }
    expect(hits).toEqual([]);
  });

  it("matches the v1 SDK specifier and nothing similar", () => {
    const imports = (code: string): string[] =>
      importSpecifiers(parseSource(code, "probe.ts"))
        .map(({ specifier }) => specifier)
        .filter((specifier) => V1_SDK.test(specifier));
    expect(
      imports('import { Client } from "@modelcontextprotocol/sdk/client/index.js";')
    ).toHaveLength(1);
    expect(imports('const m = await import("@modelcontextprotocol/sdk");')).toHaveLength(1);
    expect(imports('import { Client } from "@modelcontextprotocol/client";')).toEqual([]);
    expect(imports('// import x from "@modelcontextprotocol/sdk"')).toEqual([]);
  });
});
