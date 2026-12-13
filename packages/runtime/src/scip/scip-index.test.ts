import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it, beforeEach, vi } from "vitest";

import {
  clearScipIndexCache,
  findScipSymbolSites,
  MAX_RESIDENT_SCIP_INDEXES,
  scipIndexStatus
} from "./scip-index.js";
import { normalizeRange, parseScipIndex, scipSymbolName } from "./scip-proto.js";
import { makeTempDir } from "@mokun/core/test-support";

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return { ...actual, readFile: vi.fn(actual.readFile) };
});

// ── Minimal SCIP protobuf writer, so fixtures are real wire format ──────────
function varint(value: number): number[] {
  const out: number[] = [];
  let v = value;
  while (v > 0x7f) {
    out.push((v & 0x7f) | 0x80);
    v = Math.floor(v / 128);
  }
  out.push(v);
  return out;
}

const tag = (field: number, wire: number): number[] => varint((field << 3) | wire);

function lengthDelimited(field: number, payload: number[]): number[] {
  return [...tag(field, 2), ...varint(payload.length), ...payload];
}

const str = (field: number, value: string): number[] =>
  lengthDelimited(field, [...new TextEncoder().encode(value)]);

function occurrence(range: number[], symbol: string, roles: number): number[] {
  const packed = range.flatMap((n) => varint(n));
  return [
    ...lengthDelimited(1, packed),
    ...str(2, symbol),
    ...(roles > 0 ? [...tag(3, 0), ...varint(roles)] : [])
  ];
}

function document(relativePath: string, occurrences: number[][]): number[] {
  return [...str(1, relativePath), ...occurrences.flatMap((o) => lengthDelimited(2, o))];
}

function index(projectRoot: string, documents: number[][]): Uint8Array {
  return new Uint8Array([
    ...lengthDelimited(1, str(3, projectRoot)),
    ...documents.flatMap((d) => lengthDelimited(2, d))
  ]);
}

const SYM_FN = "scip-typescript npm demo 1.0.0 src/`lib.ts`/enforceRetryBudget().";

async function writeFixture(): Promise<string> {
  const root = await makeTempDir("mokun-scip-");
  await mkdir(path.join(root, ".mokun"), { recursive: true });
  const buf = index("file:///demo", [
    document("src/lib.ts", [occurrence([0, 16, 0, 34], SYM_FN, 1)]),
    document("src/app.ts", [
      occurrence([0, 9, 0, 27], SYM_FN, 0),
      occurrence([2, 6, 2, 24], SYM_FN, 0)
    ])
  ]);
  await writeFile(path.join(root, ".mokun", "index.scip"), buf);
  return root;
}

beforeEach(() => {
  clearScipIndexCache();
});

describe("scip wire decoding", () => {
  it("round-trips documents, occurrences and roles", () => {
    const parsed = parseScipIndex(
      index("file:///demo", [document("src/lib.ts", [occurrence([0, 16, 0, 34], SYM_FN, 1)])])
    );
    expect(parsed.projectRoot).toBe("file:///demo");
    expect(parsed.documents).toHaveLength(1);
    expect(parsed.documents[0]!.relativePath).toBe("src/lib.ts");
    expect(parsed.documents[0]!.occurrences[0]!.symbol).toBe(SYM_FN);
    expect(parsed.documents[0]!.occurrences[0]!.symbolRoles).toBe(1);
  });

  it("expands a three-element single-line range", () => {
    expect(normalizeRange([4, 2, 9])).toEqual([4, 2, 4, 9]);
    expect(normalizeRange([4, 2, 6, 9])).toEqual([4, 2, 6, 9]);
  });
});

describe("scip symbol names", () => {
  it("reads the identifier out of each descriptor kind", () => {
    expect(scipSymbolName(SYM_FN)).toBe("enforceRetryBudget");
    expect(scipSymbolName("scip-typescript npm d 1.0 src/`a.ts`/LIMIT.")).toBe("LIMIT");
    expect(scipSymbolName("scip-typescript npm d 1.0 lib/`x.d.ts`/Console#log().")).toBe("log");
    expect(scipSymbolName("scip-typescript npm d 1.0 src/`a.ts`/Widget#")).toBe("Widget");
  });

  it("ignores descriptors that are not navigable names", () => {
    // A file namespace would otherwise register as the symbol "ts".
    expect(scipSymbolName("scip-typescript npm d 1.0 src/`lib.ts`/")).toBe("");
    // Parameters would flood the name index with every `n` and `options`.
    expect(scipSymbolName("scip-typescript npm d 1.0 src/`lib.ts`/fn().(n)")).toBe("");
    expect(scipSymbolName("local 4")).toBe("");
    expect(scipSymbolName("")).toBe("");
  });
});

describe("scip symbol sites", () => {
  it("separates the definition from its cross-file references", async () => {
    const root = await writeFixture();
    const sites = await findScipSymbolSites({ workspaceRoot: root, symbol: "enforceRetryBudget" });

    expect(sites).not.toBeNull();
    // 1-based, matching the language-server contract.
    expect(sites!.definitions).toEqual([{ path: "src/lib.ts", line: 1, column: 17 }]);
    expect(sites!.references).toEqual([
      { path: "src/app.ts", line: 1, column: 10 },
      { path: "src/app.ts", line: 3, column: 7 }
    ]);
  });

  it("resolves a qualified name to the member of that owner", async () => {
    const root = await makeTempDir("mokun-scip-qualified-");
    await mkdir(path.join(root, ".mokun"), { recursive: true });
    const onButton = "scip-typescript npm demo 1.0.0 src/`ui.ts`/Button#handleClick().";
    const onLink = "scip-typescript npm demo 1.0.0 src/`ui.ts`/Link#handleClick().";
    await writeFile(
      path.join(root, ".mokun", "index.scip"),
      index("file:///demo", [
        document("src/ui.ts", [
          occurrence([1, 2, 1, 13], onButton, 1),
          occurrence([5, 2, 5, 13], onLink, 1)
        ])
      ])
    );

    const sites = await findScipSymbolSites({ workspaceRoot: root, symbol: "Link.handleClick" });
    expect(sites?.definitions).toEqual([{ path: "src/ui.ts", line: 6, column: 3 }]);
    expect(
      await findScipSymbolSites({ workspaceRoot: root, symbol: "Menu.handleClick" })
    ).toBeNull();
    expect(
      (await findScipSymbolSites({ workspaceRoot: root, symbol: "handleClick" }))?.definitions
    ).toHaveLength(2);
  });

  it("parses the index once for concurrent callers", async () => {
    const root = await writeFixture();
    vi.mocked(readFile).mockClear();
    await Promise.all([
      findScipSymbolSites({ workspaceRoot: root, symbol: "enforceRetryBudget" }),
      findScipSymbolSites({ workspaceRoot: root, symbol: "enforceRetryBudget" }),
      scipIndexStatus(root)
    ]);
    const indexReads = vi
      .mocked(readFile)
      .mock.calls.filter(([file]) => String(file).endsWith("index.scip"));
    expect(indexReads).toHaveLength(1);
  });

  it("returns null for an unknown symbol rather than an empty answer", async () => {
    const root = await writeFixture();
    expect(await findScipSymbolSites({ workspaceRoot: root, symbol: "nope" })).toBeNull();
  });

  it("returns null when no index exists", async () => {
    const root = await makeTempDir("mokun-scip-empty-");
    expect(await findScipSymbolSites({ workspaceRoot: root, symbol: "anything" })).toBeNull();
    expect(await scipIndexStatus(root)).toMatchObject({ available: false });
  });

  it("degrades to null on a corrupt index instead of a partial answer", async () => {
    const root = await makeTempDir("mokun-scip-bad-");
    await mkdir(path.join(root, ".mokun"), { recursive: true });
    // Field 2 (document) claims more bytes than remain.
    await writeFile(path.join(root, ".mokun", "index.scip"), Buffer.from([0x12, 0x7f, 0x01]));
    expect(await findScipSymbolSites({ workspaceRoot: root, symbol: "x" })).toBeNull();
  });

  it("reports the indexed file count", async () => {
    const root = await writeFixture();
    expect(await scipIndexStatus(root)).toMatchObject({ available: true, documentCount: 2 });
  });
});

describe("resident scip indexes", () => {
  const indexReads = () =>
    vi.mocked(readFile).mock.calls.filter(([file]) => String(file).endsWith("index.scip")).length;
  const lookup = (root: string) =>
    findScipSymbolSites({ workspaceRoot: root, symbol: "enforceRetryBudget" });

  it("re-parses the oldest root once more roots than the bound were consulted", async () => {
    const roots: string[] = [];
    for (let i = 0; i <= MAX_RESIDENT_SCIP_INDEXES; i += 1) roots.push(await writeFixture());
    for (const root of roots) await lookup(root);

    vi.mocked(readFile).mockClear();
    await lookup(roots.at(-1)!);
    expect(indexReads()).toBe(0);
    await lookup(roots[0]!);
    expect(indexReads()).toBe(1);
  });
});
