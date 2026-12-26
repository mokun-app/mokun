import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it, vi } from "vitest";
import { projectStatePath } from "../project-state/project-state-dir.js";
import {
  getIndexedSymbols,
  getIndexedSymbolsWhenScanned,
  getSymbolIndexStore,
  MAX_RESIDENT_SYMBOL_INDEXES,
  reindexSymbolFile
} from "./symbol-index.js";
import { splitQualifiedSymbol } from "./qualified-symbol.js";

/**
 * Keeps the next parser load for a file below `root` back: the first one of a
 * fresh store is its scan's. Scans of earlier tests may still run beside it.
 */
const parsers = vi.hoisted(() => ({ hold: null as { root: string; until: Promise<void> } | null }));
vi.mock("./language-parser.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("./language-parser.js")>();
  return {
    ...original,
    loadRequiredLanguageParsers: async (files: string[]) => {
      const hold = parsers.hold;
      if (hold && files.some((file) => file.startsWith(hold.root))) {
        parsers.hold = null;
        await hold.until;
      }
      return original.loadRequiredLanguageParsers(files);
    }
  };
});

async function seedWorkspace(): Promise<{
  root: string;
  files: { a: string; b: string; c: string };
}> {
  const root = await makeTempDir("mokun-symbol-index-");
  await mkdir(path.join(root, "src"), { recursive: true });
  const files = {
    a: path.join(root, "src", "a.ts"),
    b: path.join(root, "src", "b.ts"),
    c: path.join(root, "src", "c.ts")
  };
  await writeFile(files.a, "export function shared() {\n  return 1;\n}\nshared();\n");
  await writeFile(files.b, "export function shared() {\n  return 2;\n}\nexport const onlyB = 1;\n");
  await writeFile(files.c, "import { shared } from './a';\nshared();\n");
  return { root, files };
}

describe("symbol index name lookup", () => {
  it("returns hits in file insertion order, then symbol order, honouring type and limit", async () => {
    const { root, files } = await seedWorkspace();
    const store = getSymbolIndexStore(root);
    await store.initialize(root);
    for (const file of [files.a, files.b, files.c]) await reindexSymbolFile(root, file);

    const hits = getIndexedSymbols(root, "shared");
    const names = hits.map((h) => `${path.basename(h.path)}:${h.type}:${h.startLine}`);
    expect(names.indexOf("a.ts:definition:0")).toBeLessThan(names.indexOf("b.ts:definition:0"));
    expect(hits.filter((h) => h.type === "definition")).toHaveLength(2);
    expect(
      getIndexedSymbols(root, "shared", "definition").every((h) => h.type === "definition")
    ).toBe(true);
    expect(getIndexedSymbols(root, "shared", undefined, 1)).toHaveLength(1);
    expect(getIndexedSymbols(root, "missing")).toEqual([]);

    // Re-indexing a file keeps its place; dropping a symbol drops its hit.
    await writeFile(files.a, "export function renamed() {\n  return 1;\n}\n");
    await reindexSymbolFile(root, files.a);
    expect(
      getIndexedSymbols(root, "shared", "definition").map((h) => path.basename(h.path))
    ).toEqual(["b.ts"]);
    expect(getIndexedSymbols(root, "renamed", "definition")).toHaveLength(1);

    await store.removeFile(files.b);
    expect(getIndexedSymbols(root, "shared", "definition")).toEqual([]);
  });

  it("drops the stored entry when the file can no longer be indexed", async () => {
    const { root, files } = await seedWorkspace();
    const store = getSymbolIndexStore(root);
    await store.initialize(root);
    await store.whenScanned();
    const definingFiles = () =>
      getIndexedSymbols(root, "shared", "definition").map((hit) => path.basename(hit.path));
    expect(definingFiles()).toEqual(["a.ts", "b.ts"]);

    // Past the index size cap indexFile yields no entry.
    await writeFile(files.a, `export function shared() {}\n// ${"x".repeat(1024 * 1024)}\n`);
    await reindexSymbolFile(root, files.a);
    expect(definingFiles()).toEqual(["b.ts"]);
  });

  it("keeps a re-indexed file at its original position among the hits", async () => {
    const { root, files } = await seedWorkspace();
    const store = getSymbolIndexStore(root);
    await store.initialize(root);
    await reindexSymbolFile(root, files.a);
    await reindexSymbolFile(root, files.b);
    await writeFile(files.a, "export function other() {}\n");
    await reindexSymbolFile(root, files.a);
    await writeFile(files.a, "export function shared() {}\n");
    await reindexSymbolFile(root, files.a);

    const order = getIndexedSymbols(root, "shared", "definition").map((h) => path.basename(h.path));
    expect(order).toEqual(["a.ts", "b.ts"]);
  });
});

describe("symbol index persistence", () => {
  it("coalesces edits into one atomic write on flush", async () => {
    const { root, files } = await seedWorkspace();
    const store = getSymbolIndexStore(root);
    await store.initialize(root);
    const indexFile = path.join(projectStatePath(root, "symbol-index"), "index.json");

    await reindexSymbolFile(root, files.a);
    await reindexSymbolFile(root, files.b);
    await store.flush();

    const saved = JSON.parse(await readFile(indexFile, "utf8")) as {
      version: number;
      files: Record<string, unknown>;
    };
    expect(saved.version).toBe(1);
    expect(Object.keys(saved.files)).toEqual(expect.arrayContaining(["src/a.ts", "src/b.ts"]));
    expect(existsSync(`${indexFile}.tmp`)).toBe(false);

    await store.removeFile(files.b);
    await store.flush();
    const afterRemove = JSON.parse(await readFile(indexFile, "utf8")) as {
      files: Record<string, unknown>;
    };
    expect(Object.keys(afterRemove.files)).not.toContain("src/b.ts");
  });
});

describe("symbol index edits while the first scan runs", () => {
  /** A store whose scan has listed the files and waits before it reads the first one. */
  async function pausedScan() {
    const { root, files } = await seedWorkspace();
    let resume = () => {};
    const until = new Promise<void>((resolve) => {
      resume = resolve;
    });
    parsers.hold = { root, until };
    const store = getSymbolIndexStore(root);
    await store.initialize(root);
    await vi.waitFor(() => expect(parsers.hold).toBeNull());
    const finishScan = async () => {
      resume();
      await store.whenScanned();
    };
    return { root, files, store, finishScan };
  }

  it("does not bring back a file that was removed meanwhile", async () => {
    const { root, files, store, finishScan } = await pausedScan();
    store.removeFile(files.b);
    await finishScan();
    expect(
      getIndexedSymbols(root, "shared", "definition").map((h) => path.basename(h.path))
    ).toEqual(["a.ts"]);
  });

  it("keeps a file that was created and indexed meanwhile", async () => {
    const { root, finishScan } = await pausedScan();
    const added = path.join(root, "src", "added.ts");
    await writeFile(added, "export function brandNew() {}\n");
    await reindexSymbolFile(root, added);
    await finishScan();
    expect(getIndexedSymbols(root, "brandNew", "definition")).toHaveLength(1);
  });
});

describe("symbol index scope", () => {
  it("indexes only git-visible files and prunes entries that left the tree", async () => {
    const { execFileSync } = await import("node:child_process");
    const root = await makeTempDir("mokun-symbol-scope-");
    execFileSync("git", ["init", "-q"], { cwd: root, stdio: "pipe" });
    await writeFile(path.join(root, ".gitignore"), "refs/\n");
    await mkdir(path.join(root, "src"), { recursive: true });
    await writeFile(path.join(root, "src", "own.ts"), "export function ownThing() {}\n");
    await mkdir(path.join(root, "refs", "other", ".git"), { recursive: true });
    await writeFile(
      path.join(root, "refs", "other", "dep.ts"),
      "export function foreignThing() {}\n"
    );
    const store = getSymbolIndexStore(root);
    await store.initialize(root);
    await vi.waitFor(() =>
      expect(getIndexedSymbols(root, "ownThing", "definition")).toHaveLength(1)
    );
    expect(getIndexedSymbols(root, "foreignThing")).toEqual([]);
  });
});

describe("symbol index scope by directory depth", () => {
  it("indexes source under a nested build/ directory but not the top-level build output", async () => {
    const root = await makeTempDir("mokun-symbol-depth-");
    await mkdir(path.join(root, "src", "build"), { recursive: true });
    await mkdir(path.join(root, "build"), { recursive: true });
    await mkdir(path.join(root, "node_modules", "dep"), { recursive: true });
    await writeFile(path.join(root, "src", "build", "step.ts"), "export function runStep() {}\n");
    await writeFile(path.join(root, "build", "bundle.js"), "function bundled() {}\n");
    await writeFile(path.join(root, "node_modules", "dep", "i.js"), "function vendored() {}\n");
    const store = getSymbolIndexStore(root);
    await store.initialize(root);
    await store.whenScanned();

    expect(getIndexedSymbols(root, "runStep", "definition")).toHaveLength(1);
    expect(getIndexedSymbols(root, "bundled")).toEqual([]);
    expect(getIndexedSymbols(root, "vendored")).toEqual([]);
  });
});

describe("symbol index start and lookup", () => {
  it("shares one start between concurrent initialize calls", async () => {
    const { root } = await seedWorkspace();
    const store = getSymbolIndexStore(root);

    const first = store.initialize(root);
    const second = store.initialize(root);

    expect(second).toBe(first);
    await first;
    await store.whenScanned();
  });

  it("makes a lookup that finds nothing wait for the running scan", async () => {
    const { root } = await seedWorkspace();
    await getSymbolIndexStore(root).initialize(root);

    expect(await getIndexedSymbolsWhenScanned(root, "shared", "definition")).toHaveLength(2);
  });

  it("finds a member by its qualified name through the leaf identifier", async () => {
    const { root } = await seedWorkspace();
    const store = getSymbolIndexStore(root);
    await store.initialize(root);
    await store.whenScanned();

    expect(getIndexedSymbols(root, "Mod.shared", "definition")).toHaveLength(2);
    expect(getIndexedSymbols(root, "Mod::shared", "definition")).toHaveLength(2);
  });

  it("splits qualified names at dots and double colons", () => {
    expect(splitQualifiedSymbol("MyClass.handleClick")).toEqual({
      leaf: "handleClick",
      owner: "MyClass"
    });
    expect(splitQualifiedSymbol("pkg::Type::run")).toEqual({ leaf: "run", owner: "Type" });
    expect(splitQualifiedSymbol("plain")).toEqual({ leaf: "plain" });
  });
});

describe("resident symbol indexes", () => {
  it("lets the least recently used root go once the bound is exceeded", () => {
    const roots = Array.from({ length: MAX_RESIDENT_SYMBOL_INDEXES + 1 }, (_, i) =>
      path.join("/tmp", "mokun-fixture-roots", `project-${i}`)
    );
    const first = getSymbolIndexStore(roots[0]!);
    for (const root of roots.slice(1)) getSymbolIndexStore(root);

    expect(getSymbolIndexStore(roots.at(-1)!)).toBe(getSymbolIndexStore(roots.at(-1)!));
    expect(getSymbolIndexStore(roots[0]!)).not.toBe(first);
  });

  it("keeps a root that is read again while others come and go", () => {
    const roots = Array.from({ length: MAX_RESIDENT_SYMBOL_INDEXES + 1 }, (_, i) =>
      path.join("/tmp", "mokun-fixture-roots", `busy-${i}`)
    );
    const busy = getSymbolIndexStore(roots[0]!);
    for (const root of roots.slice(1)) {
      getSymbolIndexStore(root);
      expect(getSymbolIndexStore(roots[0]!)).toBe(busy);
    }
  });
});
