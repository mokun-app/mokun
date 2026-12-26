/**
 * Phase 3A — pin TypeScript strictness flags from tsconfig.base.json.
 * Package tsconfigs must extend the base and must not weaken these flags.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

const REQUIRED_STRICT_FLAGS = {
  strict: true,
  noImplicitAny: true,
  noUncheckedIndexedAccess: true,
  exactOptionalPropertyTypes: true,
  useUnknownInCatchVariables: true
} as const;

const PACKAGE_TSCONFIGS = [
  "packages/runtime/tsconfig.json",
  "packages/host/tsconfig.json",
  "packages/core/tsconfig.json"
];

describe("TypeScript strictness inventory (Phase 3)", () => {
  it("pins required strict flags on tsconfig.base.json", () => {
    const base = JSON.parse(readFileSync(path.join(REPO_ROOT, "tsconfig.base.json"), "utf8")) as {
      compilerOptions: Record<string, unknown>;
    };
    for (const [flag, value] of Object.entries(REQUIRED_STRICT_FLAGS)) {
      expect(base.compilerOptions[flag], flag).toBe(value);
    }
  });

  it("requires package tsconfigs to extend the base without weakening strict flags", () => {
    for (const rel of PACKAGE_TSCONFIGS) {
      const cfg = JSON.parse(readFileSync(path.join(REPO_ROOT, rel), "utf8")) as {
        extends?: string;
        compilerOptions?: Record<string, unknown>;
      };
      expect(cfg.extends, rel).toMatch(/tsconfig\.base\.json$/);
      const opts = cfg.compilerOptions ?? {};
      for (const flag of Object.keys(REQUIRED_STRICT_FLAGS)) {
        if (flag in opts) {
          expect(opts[flag], `${rel} ${flag}`).toBe(
            REQUIRED_STRICT_FLAGS[flag as keyof typeof REQUIRED_STRICT_FLAGS]
          );
        }
      }
    }
  });
});
