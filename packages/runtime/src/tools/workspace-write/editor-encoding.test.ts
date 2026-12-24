import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

import { AnchorStateManager } from "../anchor-state-manager.js";
import { WorkspaceWriteTools } from "../workspace-write.js";
import { applySymbolReplacements } from "../../symbols/symbol-edit.js";
import { transformWorkspaceFile } from "./transform-file.js";

/** "Grüße aus Köln" plus an ASCII line, one byte per character. */
const LATIN = Buffer.from("Gr\u00fc\u00dfe aus K\u00f6ln\nport = 1\n", "latin1");
const LATIN_AFTER = Buffer.from("Gr\u00fc\u00dfe aus K\u00f6ln\nport = 2\n", "latin1");

const utf16 = (text: string): Buffer => Buffer.from(`\ufeff${text}`, "utf16le");
const bom = (text: string): Buffer => Buffer.from(`\ufeff${text}`, "utf8");

async function workspace(files: Record<string, Buffer | string>) {
  const root = await makeTempDir("mokun-editor-encoding-");
  for (const [name, bytes] of Object.entries(files)) {
    await writeFile(path.join(root, name), bytes);
  }
  return {
    root,
    tools: new WorkspaceWriteTools(root),
    bytes: (name: string) => readFile(path.join(root, name))
  };
}

afterEach(() => AnchorStateManager.reset());

describe("editors keep a file's encoding", () => {
  it("replace keeps windows-1252 bytes", async () => {
    const ws = await workspace({ "a.txt": LATIN });
    await ws.tools.replace("a.txt", "port = 1", "port = 2");
    expect(await ws.bytes("a.txt")).toEqual(LATIN_AFTER);
  });

  it("replaceMany and replaceManyAcrossFiles keep windows-1252 and UTF-16", async () => {
    const ws = await workspace({ "a.txt": LATIN, "b.txt": utf16("port = 1\n") });
    await ws.tools.replaceMany("a.txt", [{ oldText: "port = 1", newText: "port = 2" }]);
    await ws.tools.replaceManyAcrossFiles([
      { relativePath: "b.txt", edits: [{ oldText: "port = 1", newText: "port = 2" }] }
    ]);
    expect(await ws.bytes("a.txt")).toEqual(LATIN_AFTER);
    expect(await ws.bytes("b.txt")).toEqual(utf16("port = 2\n"));
  });

  it("patch keeps the encoding, also across a move", async () => {
    const ws = await workspace({ "a.txt": LATIN, "b.txt": bom("port = 1\n") });
    await ws.tools.applyPatch(
      [
        "*** Begin Patch",
        "*** Update File: a.txt",
        "*** Move to: moved.txt",
        "@@",
        "-port = 1",
        "+port = 2",
        "*** Update File: b.txt",
        "@@",
        "-port = 1",
        "+port = 2",
        "*** End Patch"
      ].join("\n")
    );
    expect(await ws.bytes("moved.txt")).toEqual(LATIN_AFTER);
    expect(await ws.bytes("b.txt")).toEqual(bom("port = 2\n"));
  });

  it("append writes the tail in the file's encoding", async () => {
    const ws = await workspace({ "a.txt": LATIN, "b.txt": utf16("one\n") });
    await ws.tools.append("a.txt", "s\u00fc\u00df\n");
    await ws.tools.append("b.txt", "two\n");
    expect(await ws.bytes("a.txt")).toEqual(
      Buffer.concat([LATIN, Buffer.from("s\u00fc\u00df\n", "latin1")])
    );
    expect(await ws.bytes("b.txt")).toEqual(utf16("one\ntwo\n"));
  });

  it("refuses text the encoding cannot hold and leaves the file alone", async () => {
    const ws = await workspace({ "a.txt": LATIN });
    await expect(ws.tools.replace("a.txt", "port = 1", "port = \u2713")).rejects.toThrow(
      "windows-1252"
    );
    await expect(ws.tools.append("a.txt", "\u2713")).rejects.toThrow("windows-1252");
    expect(await ws.bytes("a.txt")).toEqual(LATIN);
  });

  it("a structured transform keeps the encoding", async () => {
    const ws = await workspace({ "a.txt": LATIN });
    const result = await transformWorkspaceFile({
      workspaceRoot: ws.root,
      relativePath: "a.txt",
      extraRoots: [],
      transform: (current) => ({ content: current.replace("port = 1", "port = 2"), value: null })
    });
    expect(result.ok).toBe(true);
    expect(await ws.bytes("a.txt")).toEqual(LATIN_AFTER);
  });

  it("a symbol replacement lands on the symbol in a BOM file", async () => {
    const ws = await workspace({
      "a.ts": bom("export function port(): number {\n  return 1;\n}\n")
    });
    const results = await applySymbolReplacements(
      ws.root,
      [
        {
          path: "a.ts",
          symbol: "port",
          text: "export function port(): number {\n  return 2;\n}"
        }
      ],
      (rel) => path.resolve(ws.root, rel)
    );
    expect(results.map((r) => r.success)).toEqual([true]);
    expect(await ws.bytes("a.ts")).toEqual(
      bom("export function port(): number {\n  return 2;\n}\n")
    );
  });

  it("a whole-file create still writes what was sent", async () => {
    const ws = await workspace({ "a.txt": LATIN });
    await ws.tools.create("a.txt", "Gr\u00fc\u00dfe \u2713\n");
    expect((await ws.bytes("a.txt")).toString("utf8")).toBe("Gr\u00fc\u00dfe \u2713\n");
  });
});

describe("a damaged UTF-8 file is not read as a legacy encoding", () => {
  /** Valid two-byte characters and one stray Latin-1 byte on the second line. */
  const damaged = Buffer.concat([
    Buffer.from("Gr\u00fc\u00dfe aus K\u00f6ln\nport = 1 ", "utf8"),
    Buffer.from([0xfc]),
    Buffer.from("\n", "utf8")
  ]);
  const offset = damaged.indexOf(0xfc);

  it.each([
    ["without a byte-order mark", damaged, offset],
    [
      "behind a byte-order mark",
      Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), damaged]),
      offset + 3
    ]
  ])(
    "refuses a rewrite, naming the first invalid byte and a way out, %s",
    async (_name, bytes, at) => {
      const ws = await workspace({ "a.txt": bytes });
      const named = `byte offset ${at} (line 2)`;
      await expect(ws.tools.replace("a.txt", "port = 1", "port = \u00fc")).rejects.toThrow(named);
      await expect(ws.tools.replace("a.txt", "port = 1", "port = 2")).rejects.toThrow(
        /shell command.*file-creation tool/
      );
      expect(await ws.bytes("a.txt")).toEqual(bytes);
    }
  );

  it.each([
    ["without a byte-order mark", damaged],
    ["behind a byte-order mark", Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), damaged])]
  ])("appends UTF-8 and leaves the existing bytes as they are, %s", async (_name, bytes) => {
    const ws = await workspace({ "a.txt": bytes });
    await ws.tools.append("a.txt", "gr\u00fcn\n");
    expect(await ws.bytes("a.txt")).toEqual(
      Buffer.concat([bytes, Buffer.from("gr\u00fcn\n", "utf8")])
    );
  });

  it("keeps a windows-1252 file whose letters happen to form one UTF-8 pair", async () => {
    const bytes = Buffer.from("CAF\u00c9\u00bb\nK\u00f6ln, M\u00fcnchen\nport = 1\n", "latin1");
    const ws = await workspace({ "a.txt": bytes });
    await ws.tools.replace("a.txt", "port = 1", "port = 2");
    expect((await ws.bytes("a.txt")).toString("latin1")).toContain("port = 2");
    expect((await ws.bytes("a.txt")).length).toBe(bytes.length);
  });

  it("a symbol replacement keeps windows-1252 bytes", async () => {
    const source =
      "const label = 'Gr\u00f6\u00dfe';\n\nexport function port(): number {\n  return 1;\n}\n";
    const ws = await workspace({ "a.ts": Buffer.from(source, "latin1") });
    const results = await applySymbolReplacements(
      ws.root,
      [{ path: "a.ts", symbol: "port", text: "export function port(): number {\n  return 2;\n}" }],
      (rel) => path.resolve(ws.root, rel)
    );
    expect(results.map((r) => r.success)).toEqual([true]);
    expect(await ws.bytes("a.ts")).toEqual(
      Buffer.from(source.replace("return 1", "return 2"), "latin1")
    );
  });
});
