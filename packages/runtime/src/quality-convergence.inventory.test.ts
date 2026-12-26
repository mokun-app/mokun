/**
 * Phase 8 — permanent quality ratchet files must remain present.
 * Domain inventories own semantics; this only prevents silent deletion of the pin set.
 */

import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

const PERMANENT_PINS = [
  "packages/runtime/src/package-boundary.inventory.test.ts",
  "packages/runtime/src/swift-client-boundary.inventory.test.ts",
  "packages/host/src/gui/cli-runtime-import.inventory.test.ts",
  "packages/runtime/src/structural-debt.inventory.test.ts",
  "packages/runtime/src/function-length.baseline.json",
  "scripts/release/product-source-scan.mjs",
  "packages/runtime/src/type-hygiene.inventory.test.ts",
  "packages/runtime/src/typescript-strictness.inventory.test.ts",
  "packages/runtime/src/error-observability.inventory.test.ts",
  "packages/runtime/src/test-quality.inventory.test.ts",
  "scripts/release/docs-truth.inventory.test.mjs",
  "packages/runtime/src/agent/parallel-plane-inventory.test.ts",
  "scripts/release/coverage-baseline.json",
  "scripts/release/coverage-ratchet.mjs",
  "scripts/release/flake-quarantine.json",
  "scripts/release/open-dependency-range-baseline.json",
  "scripts/release/open-range-ratchet.mjs",
  "scripts/release/type-aware-lint-baseline.json",
  "scripts/release/type-aware-lint-ratchet.mjs",
  "scripts/release/ci-gates.mjs",
  "scripts/release/check-bundle-freshness.mjs",
  "scripts/release/check-bundle-freshness.test.mjs",
  "scripts/bundle-dep-pin.json",
  "scripts/bundle-dep-tiers.json",
  "scripts/bundle-package-lock.json",
  "scripts/release/code-quality-evidence.mjs"
] as const;

describe("quality convergence permanent pins (Phase 8)", () => {
  it("keeps every permanent ratchet owner on disk", () => {
    const missing = PERMANENT_PINS.filter((rel) => !existsSync(path.join(REPO_ROOT, rel)));
    expect(missing).toEqual([]);
  });
});
