/**
 * Completeness pin: CLI must import runtime via `@mokun/runtime`.
 * A relative `packages/runtime/src/...` import compiles in the monorepo but
 * resolves to a missing path in the macOS app bundle (only `dist` is staged).
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { importSpecifiers, parseSource } from "../../../../scripts/release/source-ast.mjs";

const CLI_SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEEP_RUNTIME_SRC = /runtime\/src\//;

function walkSource(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist") continue;
    const abs = path.join(dir, name);
    const st = statSync(abs);
    if (st.isDirectory()) {
      walkSource(abs, out);
      continue;
    }
    if (/\.(ts|mjs|js)$/.test(name) && !name.endsWith(".d.ts") && !name.endsWith(".test.ts")) {
      out.push(abs);
    }
  }
  return out;
}

describe("CLI runtime import surface", () => {
  it("does not deep-import packages/runtime/src (bundle-invisible)", () => {
    const hits: string[] = [];
    for (const abs of walkSource(CLI_SRC)) {
      if (
        importSpecifiers(parseSource(readFileSync(abs, "utf8"), abs)).some((i) =>
          DEEP_RUNTIME_SRC.test(i.specifier)
        )
      ) {
        hits.push(path.relative(CLI_SRC, abs));
      }
    }
    expect(hits).toEqual([]);
  });
});
