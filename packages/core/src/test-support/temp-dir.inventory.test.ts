/**
 * Ratchet: tests create temp dirs only through `@mokun/core/test-support`
 * (`makeTempDir` / `makeTempDirSync`), which removes them per test / per file.
 * A direct `mkdtemp` in a test leaked ~83k dirs (~14 GB) into the user temp dir
 * in one day of runs. Production code is out of scope — the per-run TMPDIR
 * backstop (scripts/test/vitest-global-setup.mjs) covers what it leaves behind.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { allNodes, parseSource } from "../../../../scripts/release/source-ast.mjs";

const SELF = fileURLToPath(import.meta.url);
const REPO_ROOT = path.resolve(path.dirname(SELF), "../../../..");
const SCAN_ROOTS = [
  "packages/core/src",
  "packages/runtime/src",
  "packages/cli/src",
  "apps/tauri-gui/src",
  "scripts"
];
const SKIP_DIRS = new Set(["node_modules", "dist", ".build", "Resources"]);
const TEST_FILE = /\.test\.(ts|tsx|mts|mjs|js)$/;
const DIRECT_MKDTEMP = /^mkdtemp(?:Sync)?$/;

const SYSTEM_TMPDIR = /^tmpdir$/;

/**
 * Test files that still name `os.tmpdir()`: a dir built under it by hand is
 * never removed. Shrink-only — a new file fails, and so does a row whose file
 * no longer names it. A test that only reads the system temp path (a sandbox
 * policy input) moves to `TMPDIR_READ_ONLY` with its reason.
 */
const TMPDIR_BASELINE: ReadonlySet<string> = new Set<string>([]);

/** Repo-relative test file → why it reads the system temp path without creating anything under it. */
const TMPDIR_READ_ONLY: ReadonlyMap<string, string> = new Map([
  ["packages/core/src/test-support/temp-dir.test.ts", "asserts where the helper roots its dirs"],
  [
    "packages/runtime/src/ipc/artifact-files.test.ts",
    "probes whether the temp root's case-folded path exists"
  ],
  [
    "packages/runtime/src/permissions/path-allowlist.test.ts",
    "the OS temp folder is the policy input under test"
  ],
  [
    "packages/runtime/src/skills/skill-hook-trust-store.test.ts",
    "derives the filesystem root of the temp path for a sandbox probe home"
  ],
  [
    "packages/runtime/src/tools/definitions/handlers/skill-file-copy-handler.test.ts",
    "probes case-insensitivity and aliasing of the temp root"
  ],
  [
    "packages/runtime/src/tools/shell-sandbox/config-confinement.test.ts",
    "the OS temp folder is a sandbox profile input under test"
  ],
  [
    "packages/runtime/src/tools/shell-sandbox/project-consent-files.inventory.test.ts",
    "names a never-created project path under the temp root"
  ],
  [
    "packages/runtime/src/tools/shell-sandbox/shell-sandbox.integration.test.ts",
    "sandbox escape checks name the system temp folder"
  ],
  [
    "packages/runtime/src/tools/shell-sandbox/shell-sandbox.test.ts",
    "canonicalizes the host temp folder as a sandbox input"
  ],
  [
    "packages/runtime/src/tools/shell-sandbox/windows-sandbox.test.ts",
    "asserts the system temp folder is not a writable root"
  ]
]);

/** Repo-relative test file → why it must call mkdtemp directly. Keep empty unless justified. */
const ALLOWLIST: ReadonlyMap<string, string> = new Map();

function walkTests(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const abs = path.join(dir, name);
    if (statSync(abs).isDirectory()) walkTests(abs, out);
    else if (TEST_FILE.test(name) && abs !== SELF) out.push(abs);
  }
  return out;
}

function namesIdentifier(text: string, fileName: string, name: RegExp): boolean {
  return allNodes(parseSource(text, fileName)).some(
    (node) => ts.isIdentifier(node) && name.test(node.text)
  );
}

/** Whether the module names `mkdtemp` / `mkdtempSync` in code (an import, a call or a member access). */
function usesMkdtemp(text: string, fileName: string): boolean {
  return namesIdentifier(text, fileName, DIRECT_MKDTEMP);
}

function testFilesNaming(name: RegExp): string[] {
  return SCAN_ROOTS.flatMap((root) => walkTests(path.join(REPO_ROOT, root)))
    .map((abs) => path.relative(REPO_ROOT, abs).split(path.sep).join("/"))
    .filter((rel) => namesIdentifier(readFileSync(path.join(REPO_ROOT, rel), "utf8"), rel, name))
    .sort();
}

describe("test temp-dir inventory", () => {
  it("no test file calls mkdtemp directly", () => {
    const offenders = SCAN_ROOTS.flatMap((root) => walkTests(path.join(REPO_ROOT, root)))
      .map((abs) => path.relative(REPO_ROOT, abs).split(path.sep).join("/"))
      .filter((rel) => !ALLOWLIST.has(rel))
      .filter((rel) => usesMkdtemp(readFileSync(path.join(REPO_ROOT, rel), "utf8"), rel));
    expect(offenders, "use makeTempDir/makeTempDirSync from @mokun/core/test-support").toEqual([]);
  });

  it("no new test file builds a dir under os.tmpdir(), and fixed files leave the baseline", () => {
    const naming = testFilesNaming(SYSTEM_TMPDIR).filter((rel) => !TMPDIR_READ_ONLY.has(rel));
    expect(
      naming.filter((rel) => !TMPDIR_BASELINE.has(rel)),
      "use makeTempDir/makeTempDirSync from @mokun/core/test-support"
    ).toEqual([]);
    expect(
      [...TMPDIR_BASELINE].filter((rel) => !naming.includes(rel)),
      "remove the fixed file from TMPDIR_BASELINE"
    ).toEqual([]);
  });

  it("allowlist entries still exist and still need the exception", () => {
    for (const rel of ALLOWLIST.keys()) {
      const source = readFileSync(path.join(REPO_ROOT, rel), "utf8");
      expect(usesMkdtemp(source, rel), rel).toBe(true);
    }
  });

  it("recognizes a direct mkdtemp but not a mention in a comment or string", () => {
    expect(usesMkdtemp('import { mkdtemp } from "node:fs/promises";', "a.test.ts")).toBe(true);
    expect(
      usesMkdtemp('const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x-"));', "a.test.ts")
    ).toBe(true);
    expect(usesMkdtemp("// never call mkdtemp here\nconst note = 'mkdtemp';", "a.test.ts")).toBe(
      false
    );
  });

  it("the root vitest config wires the temp-dir setup and the per-run TMPDIR backstop", async () => {
    const loaded = (await import(pathToFileURL(path.join(REPO_ROOT, "vitest.config.ts")).href)) as {
      default: { test?: { setupFiles?: string[]; globalSetup?: string[] } };
    };
    expect(loaded.default.test?.setupFiles).toContain("scripts/test/temp-dir-setup.mjs");
    expect(loaded.default.test?.globalSetup).toContain("scripts/test/vitest-global-setup.mjs");
  });
});
