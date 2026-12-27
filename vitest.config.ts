import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";
import { CRITICAL_FILES } from "./scripts/release/coverage-ratchet.mjs";

/**
 * Critical policy owners for branch-coverage emphasis (Phase 4).
 * Global line % is informative; these paths drive the no-regression ratchet.
 */
export const CRITICAL_COVERAGE_GLOBS = CRITICAL_FILES;

export default defineConfig({
  resolve: {
    alias: {
      // The whiteboard editor core is browser source (own tsconfig, not in
      // runtime dist); Tauri tests import it by this name.
      "@mokun/runtime/whiteboard-editor": fileURLToPath(
        new URL("./packages/runtime/src/whiteboard-editor/index.ts", import.meta.url)
      ),
      // The design preview agent's wire (types + decoders), same arrangement.
      "@mokun/runtime/design-preview-agent": fileURLToPath(
        new URL("./packages/runtime/src/design-preview-agent/index.ts", import.meta.url)
      )
    }
  },
  test: {
    include: [
      "packages/**/*.test.ts",
      "scripts/release/**/*.test.mjs",
      "scripts/*.test.mjs",
      // Tauri Slice 1: pure Node tests only (no DOM globals). The app's own
      // vitest config owns the future jsdom project; keep it out of this file
      // so DOM globals never contaminate Node tests.
      "apps/tauri-gui/src/**/*.test.ts",
      "apps/tui/src/**/*.test.ts"
    ],
    // The vendored CodeGraph keeps its own config (globals, Node env); `npm run test -w @mokun/codegraph`.
    exclude: [...configDefaults.exclude, "packages/codegraph/**"],
    // The orchestrator suite is integration-style: each test drives the full
    // agent loop over many turns with real temp-dir file I/O, so wall-clock can
    // reach 15-25s under parallel CPU contention. The 5s Vitest default made
    // those flake nondeterministically (5 vs 22 failures across runs). Give the
    // whole suite realistic headroom — this only bounds hung tests; it does not
    // slow passing ones.
    testTimeout: 30000,
    hookTimeout: 30000,
    // Temp-dir hygiene: tests create dirs only via `@mokun/core/test-support`
    // (removed per test / per file by the setup file); the global setup points
    // TMPDIR at a per-run dir and deletes it as a backstop.
    globalSetup: ["scripts/test/vitest-global-setup.mjs"],
    setupFiles: ["scripts/test/temp-dir-setup.mjs"],
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary", "html"],
      reportsDirectory: "coverage",
      include: [
        "packages/runtime/src/**/*.ts",
        "packages/host/src/**/*.ts",
        "packages/core/src/**/*.ts"
      ],
      exclude: [
        "**/*.test.ts",
        "**/*.inventory.test.ts",
        "**/dist/**",
        "**/node_modules/**",
        "**/*.d.ts"
      ],
      // Observe-first: thresholds are enforced by scripts/release/coverage-ratchet.mjs
      // against the checked-in baseline, not by hard-failing Vitest on first run.
      thresholds: undefined
    }
  }
});
