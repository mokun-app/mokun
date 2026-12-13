/**
 * A package launcher the host starts (outside the OS shell sandbox) must not
 * read a cache the sandbox can write: the sandbox may fill `~/.npm/_npx`,
 * `~/.cache/uv`, and the host would then run what it finds there.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import {
  calleeName,
  calls,
  newExpressions,
  parseSource,
  propertyAssignments
} from "../../../../scripts/release/source-ast.mjs";

const RUNTIME_SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LAUNCHERS = new Set(["npx", "uvx", "bunx", "pnpx", "deno", "uv", "pnpm", "yarn"]);
const SPAWN_CALLEES = new Set(["spawn", "spawnSync", "execFile", "execFileSync", "execa"]);

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist") continue;
    const abs = path.join(dir, name);
    if (statSync(abs).isDirectory()) sources(abs, out);
    else if (name.endsWith(".ts") && !name.endsWith(".d.ts") && !name.includes(".test.")) {
      out.push(abs);
    }
  }
  return out;
}

const parsed = (abs: string) => parseSource(readFileSync(abs, "utf8"), abs);

describe("host launcher cache inventory", () => {
  it("builds a stdio MCP child only in stdio-client.ts, from resolveStdioMcpChildSpawn", () => {
    const owners: string[] = [];
    for (const abs of sources(RUNTIME_SRC)) {
      if (newExpressions(parsed(abs), "StdioClientTransport").length > 0) {
        owners.push(path.relative(RUNTIME_SRC, abs));
      }
    }
    expect(owners).toEqual(["mcp/stdio-client.ts"]);
    const client = parsed(path.join(RUNTIME_SRC, "mcp/stdio-client.ts"));
    expect(calls(client, "resolveStdioMcpChildSpawn").length).toBe(1);
    const envs = propertyAssignments(client, "env").map(
      ({ node }: { node: ts.PropertyAssignment }) => node.initializer.getText(client)
    );
    expect(envs).toContain("spawn.env");
  });

  it("starts no package launcher with a direct host spawn", () => {
    const hits: string[] = [];
    for (const abs of sources(RUNTIME_SRC)) {
      const sf = parsed(abs);
      for (const { node, line } of calls(sf)) {
        const name = calleeName(node);
        const first = node.arguments[0];
        if (!name || !SPAWN_CALLEES.has(name) || !first || !ts.isStringLiteralLike(first)) continue;
        if (LAUNCHERS.has(path.basename(first.text))) {
          hits.push(`${path.relative(RUNTIME_SRC, abs)}:${line}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });
});
