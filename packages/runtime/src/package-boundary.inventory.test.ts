/**
 * Phase 2 — executable package-boundary inventory.
 * Pins runtime barrel imports, CLI deep imports, core isolation, Tauri web
 * bundle isolation from the Node runtime barrel, package-level
 * dependency direction (no circular package deps), module import cycles
 * inside runtime, the import direction between runtime folders, mocked
 * module paths that name no module and how build scripts load package sources.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { committableFiles } from "../../../scripts/committable-files.mjs";
import { danglingMockPaths } from "../../../scripts/release/move-check.mjs";
import {
  LAYERING_BASELINE_PATH,
  measureLayering
} from "../../../scripts/release/runtime-layering.mjs";
import {
  directSourceImports,
  isBuildScript
} from "../../../scripts/release/script-runtime-imports.mjs";
import { importSpecifiers, parseSource } from "../../../scripts/release/source-ast.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const RUNTIME_SRC = path.join(REPO_ROOT, "packages/runtime/src");
const CORE_SRC = path.join(REPO_ROOT, "packages/core/src");
const CLI_SRC = path.join(REPO_ROOT, "packages/host/src");
const TAURI_SRC = path.join(REPO_ROOT, "apps/tauri-gui/src");

const RUNTIME_BARREL = /^@mokun\/runtime/;
const DEEP_RUNTIME_SRC = /runtime\/src\//;
const RUNTIME_OR_AGENT_IMPORT = /^@mokun\/runtime|packages\/runtime\/src/;

/** Module specifiers a file loads; `valueOnly` drops `import type` / `export type` (erased at build). */
function specifiersIn(text: string, fileName: string, valueOnly = false): string[] {
  return importSpecifiers(parseSource(text, fileName))
    .filter(({ typeOnly }) => !valueOnly || !typeOnly)
    .map(({ specifier }) => specifier);
}

function specifiersOf(abs: string, valueOnly = false): string[] {
  return specifiersIn(readFileSync(abs, "utf8"), abs, valueOnly);
}

/** Value import of the Node barrel (or a deep runtime path) into the web bundle. */
function isTauriRuntimeValueImport(specifier: string): boolean {
  return specifier === "@mokun/runtime" || DEEP_RUNTIME_SRC.test(specifier);
}

/**
 * Imports that point from a lower runtime layer into a higher one, as
 * `<from> -> <to>` in `src`-relative paths: `value` loads the target, `type`
 * only names its types. The layers are `RUNTIME_LAYERS` in
 * `scripts/release/runtime-layering.mjs`. A new row may not appear, and a row
 * whose import is gone is stale: `npm run lint:layering:baseline` rewrites the
 * file after a fix.
 */
const LAYERING_BASELINE: { value: string[]; type: string[]; mutual: string[] } = JSON.parse(
  readFileSync(LAYERING_BASELINE_PATH, "utf8")
);

function walkTests(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist") continue;
    const abs = path.join(dir, name);
    if (statSync(abs).isDirectory()) walkTests(abs, out);
    else if (/\.test\.tsx?$/.test(name)) out.push(abs);
  }
  return out;
}

function walkSource(dir: string, out: string[] = [], extensions = /\.(ts|mjs|js)$/): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist") continue;
    const abs = path.join(dir, name);
    const st = statSync(abs);
    if (st.isDirectory()) {
      walkSource(abs, out, extensions);
      continue;
    }
    if (
      extensions.test(name) &&
      !name.endsWith(".d.ts") &&
      !name.endsWith(".test.ts") &&
      !name.endsWith(".test.tsx")
    ) {
      out.push(abs);
    }
  }
  return out;
}

/** Each runtime file and the runtime files its evaluation loads (static value imports). */
function runtimeLoadGraph(): Map<string, string[]> {
  const files = walkSource(RUNTIME_SRC, [], /\.ts$/);
  const known = new Set(files);
  const graph = new Map<string, string[]>();
  for (const abs of files) {
    const loads = importSpecifiers(parseSource(readFileSync(abs, "utf8"), abs))
      .filter(
        ({ specifier, typeOnly, deferred }) => !typeOnly && !deferred && specifier.startsWith(".")
      )
      .map(({ specifier }) => path.resolve(path.dirname(abs), specifier.replace(/\.js$/, ".ts")))
      .filter((target) => known.has(target));
    graph.set(abs, loads);
  }
  return graph;
}

/** Strongly connected components of more than one node (Tarjan), each sorted, in sorted order. */
function importCycles(graph: ReadonlyMap<string, readonly string[]>): string[][] {
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const cycles: string[][] = [];
  const visit = (node: string): void => {
    index.set(node, index.size);
    low.set(node, index.get(node)!);
    stack.push(node);
    onStack.add(node);
    for (const next of graph.get(node) ?? []) {
      if (!index.has(next)) {
        visit(next);
        low.set(node, Math.min(low.get(node)!, low.get(next)!));
      } else if (onStack.has(next)) {
        low.set(node, Math.min(low.get(node)!, index.get(next)!));
      }
    }
    if (low.get(node) !== index.get(node)) return;
    const component: string[] = [];
    let member: string;
    do {
      member = stack.pop()!;
      onStack.delete(member);
      component.push(member);
    } while (member !== node);
    if (component.length > 1) cycles.push(component.sort());
  };
  for (const node of graph.keys()) if (!index.has(node)) visit(node);
  return cycles.sort((a, b) => a[0]!.localeCompare(b[0]!));
}

function readPackageDeps(packageName: string): string[] {
  const pkg = JSON.parse(
    readFileSync(path.join(REPO_ROOT, "packages", packageName, "package.json"), "utf8")
  ) as { dependencies?: Record<string, string> };
  return Object.keys(pkg.dependencies ?? {}).filter((name) => name.startsWith("@mokun/"));
}

function readTauriMokunDeps(): string[] {
  const pkg = JSON.parse(
    readFileSync(path.join(REPO_ROOT, "apps/tauri-gui/package.json"), "utf8")
  ) as { dependencies?: Record<string, string> };
  return Object.keys(pkg.dependencies ?? {}).filter((name) => name.startsWith("@mokun/"));
}

describe("package boundary inventory (Phase 2)", () => {
  it("pins zero @mokun/runtime imports inside packages/runtime/src", () => {
    const hits: string[] = [];
    for (const abs of walkSource(RUNTIME_SRC)) {
      if (specifiersOf(abs).some((specifier) => RUNTIME_BARREL.test(specifier))) {
        hits.push(path.relative(RUNTIME_SRC, abs));
      }
    }
    expect(hits).toEqual([]);
  });

  it("keeps every relative import of a runtime product file inside packages/runtime/src", () => {
    const hits: string[] = [];
    for (const abs of walkSource(RUNTIME_SRC)) {
      if (abs.endsWith(".test.ts")) continue;
      for (const specifier of specifiersOf(abs)) {
        if (!specifier.startsWith(".")) continue;
        const target = path.resolve(path.dirname(abs), specifier);
        const inside = target === RUNTIME_SRC || target.startsWith(RUNTIME_SRC + path.sep);
        // A declaration file is no module: the type checker follows the path, Node does not.
        if (!inside || /\.d\.[cm]?js$/.test(specifier)) {
          hits.push(`${path.relative(RUNTIME_SRC, abs)} -> ${specifier}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });

  it("pins the token-counting library behind utils/tokenizer.ts", () => {
    const owners = walkSource(RUNTIME_SRC)
      .filter((abs) =>
        specifiersOf(abs).some((specifier) => /^gpt-tokenizer(\/|$)/.test(specifier))
      )
      .map((abs) => path.relative(RUNTIME_SRC, abs));
    expect(owners).toEqual(["utils/tokenizer.ts"]);
  });

  it("pins core as runtime-free shared configuration", () => {
    const hits: string[] = [];
    for (const abs of walkSource(CORE_SRC)) {
      if (specifiersOf(abs).some((specifier) => RUNTIME_OR_AGENT_IMPORT.test(specifier))) {
        hits.push(path.relative(CORE_SRC, abs));
      }
    }
    expect(hits).toEqual([]);
  });

  it("pins CLI away from deep packages/runtime/src imports", () => {
    const hits: string[] = [];
    for (const abs of walkSource(CLI_SRC)) {
      if (specifiersOf(abs).some((specifier) => DEEP_RUNTIME_SRC.test(specifier))) {
        hits.push(path.relative(CLI_SRC, abs));
      }
    }
    expect(hits).toEqual([]);
  });

  it("pins package dependency direction without circular @mokun edges", () => {
    const graph = {
      core: readPackageDeps("core"),
      runtime: readPackageDeps("runtime"),
      host: readPackageDeps("host")
    };
    expect(graph.core).toEqual([]);
    expect(graph.runtime).toContain("@mokun/core");
    expect(graph.runtime).not.toContain("@mokun/host");
    expect(graph.host).toContain("@mokun/runtime");
    expect(graph.host).toContain("@mokun/core");
    // No reverse edges that would close a cycle.
    expect(graph.core.includes("@mokun/runtime")).toBe(false);
    expect(graph.core.includes("@mokun/host")).toBe(false);
    expect(graph.runtime.includes("@mokun/host")).toBe(false);
  });

  it("finds import cycles as whole components and ignores acyclic chains", () => {
    const graph = new Map([
      ["a", ["b"]],
      ["b", ["c"]],
      ["c", ["a", "d"]],
      ["d", []],
      ["e", ["e2"]],
      ["e2", ["e"]]
    ]);
    expect(importCycles(graph)).toEqual([
      ["a", "b", "c"],
      ["e", "e2"]
    ]);
  });

  it("pins runtime free of import cycles", () => {
    // A file in a cycle can be evaluated before a binding it reads at top level
    // is initialized, and which file goes first depends on the entry point: the
    // tests load one order and pass, the bundled app loads another and dies with
    // a ReferenceError at startup. Break a cycle by moving the shared piece to
    // the module both sides already depend on.
    const cycles = importCycles(runtimeLoadGraph()).map((cycle) =>
      cycle.map((abs) => path.relative(RUNTIME_SRC, abs).split(path.sep).join("/"))
    );
    expect(cycles).toEqual([]);
  });

  describe("build scripts load package sources through loadRuntimeSource", () => {
    const found = (file: string, text: string): string[] =>
      directSourceImports(parseSource(text, file), file).map(({ specifier }) => specifier);

    it("has no direct import in any script", () => {
      const direct = committableFiles(REPO_ROOT)
        .filter(isBuildScript)
        .flatMap((file) =>
          found(file, readFileSync(path.join(REPO_ROOT, file), "utf8")).map(
            (specifier) => `${file} -> ${specifier}`
          )
        );
      expect(
        direct,
        "Plain Node cannot follow a source's .js imports: wrap the import() in loadRuntimeSource (scripts/lib/runtime-source.mjs)."
      ).toEqual([]);
    });

    it.each([
      'import { a } from "../packages/runtime/src/a.ts";',
      'export * from "../packages/runtime/src/a.ts";',
      'const a = await import("../packages/runtime/src/a.ts");',
      'const P = "packages/runtime/src/a.ts"; await import(pathToFileURL(path.join(ROOT, P)).href);',
      'await import(path.join(ROOT, "packages", "runtime", "src", "a.ts"));'
    ])("finds %s", (text) => {
      expect(found("scripts/x.mjs", text)).toHaveLength(1);
    });

    it.each([
      'await loadRuntimeSource(() => import("../packages/runtime/src/a.ts"));',
      'const entry = "packages/runtime/src/a.ts"; await build({ entryPoints: [entry] });',
      'await import("../packages/runtime/dist/a.js");'
    ])("allows %s", (text) => {
      expect(found("scripts/x.mjs", text)).toEqual([]);
    });
  });

  describe("runtime layers", () => {
    const measured = measureLayering();

    it("gives every runtime folder a layer", () => {
      expect(
        measured.unlayered,
        "Add the folder to RUNTIME_LAYERS in scripts/release/runtime-layering.mjs."
      ).toEqual([]);
    });

    it("adds no import from a lower layer into a higher one", () => {
      const added = (["value", "type", "mutual"] as const).flatMap((kind) => {
        const known = new Set(LAYERING_BASELINE[kind]);
        return measured[kind].filter((edge) => !known.has(edge)).map((edge) => `${kind}: ${edge}`);
      });
      expect(
        added,
        "A lower layer may not import a higher one, and two folders of one layer may not start importing each other. Move the shared piece down to the layer both sides may use, or pass the value in; do not add a baseline row."
      ).toEqual([]);
    });

    it("drops layering baseline rows whose import is gone", () => {
      const stale = (["value", "type", "mutual"] as const).flatMap((kind) => {
        const present = new Set(measured[kind]);
        return LAYERING_BASELINE[kind]
          .filter((edge) => !present.has(edge))
          .map((edge) => `${kind}: ${edge}`);
      });
      expect(
        stale,
        "Delete these rows from layering.baseline.json (or run `npm run lint:layering:baseline`) so the class only shrinks."
      ).toEqual([]);
    });
  });

  it("mocks only modules that exist", () => {
    // A mocked path that names no file mocks nothing and reports nothing, so
    // the test keeps passing against the real module after a file moved.
    const dangling = [RUNTIME_SRC, CORE_SRC, CLI_SRC, TAURI_SRC].flatMap((root) =>
      walkTests(root).flatMap((abs) =>
        danglingMockPaths(abs).map(
          ({ specifier, line }) => `${path.relative(REPO_ROOT, abs)}:${line} ${specifier}`
        )
      )
    );
    expect(dangling).toEqual([]);
  });

  it("pins the Tauri web bundle away from runtime value imports", () => {
    const hits: string[] = [];
    for (const abs of walkSource(TAURI_SRC, [], /\.(tsx?|mjs|js)$/)) {
      if (specifiersOf(abs, true).some(isTauriRuntimeValueImport)) {
        hits.push(path.relative(TAURI_SRC, abs));
      }
    }
    expect(hits).toEqual([]);
  });

  it("classifies runtime specifiers by syntax, not by text in comments or strings", () => {
    const specifiers = (code: string, valueOnly = false): string[] =>
      specifiersIn(code, "probe.ts", valueOnly);
    expect(specifiers('import { a } from "@mokun/runtime";').some(isTauriRuntimeValueImport)).toBe(
      true
    );
    expect(
      specifiers('import type { A } from "@mokun/runtime";', true).some(isTauriRuntimeValueImport)
    ).toBe(false);
    expect(
      specifiers('import { w } from "@mokun/runtime/whiteboard-editor";').some(
        isTauriRuntimeValueImport
      )
    ).toBe(false);
    expect(specifiers('import x from "../../../packages/runtime/src/a.js";')).toEqual([
      "../../../packages/runtime/src/a.js"
    ]);
    expect(specifiers('// from "@mokun/runtime"\nconst note = "packages/runtime/src";')).toEqual(
      []
    );
  });

  it("pins the Tauri package away from @mokun runtime dependencies", () => {
    // Wire contracts are mirrored until the browser-safe runtime export lands;
    // a barrel dependency would drag Node into the Vite bundle.
    expect(readTauriMokunDeps()).toEqual([]);
  });
});
