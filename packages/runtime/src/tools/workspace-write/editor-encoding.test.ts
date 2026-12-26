import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

import { AnchorStateManager } from "../../workspace/anchor-state-manager.js";
import { WorkspaceWriteTools } from "../workspace/workspace-write.js";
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
});

describe("a whole-file rewrite and the file's encoding", () => {
  const REWRITE = "\u00c4pfel und \u00d6l\nMa\u00df = 3\n";
  const kept = (encoding: string) =>
    `The file was stored as ${encoding}, kept from the existing file. Writing the same text again stores it as plain UTF-8.`;

  it("keeps windows-1252 for new umlaut text", async () => {
    const ws = await workspace({ "a.txt": LATIN });
    const result = await ws.tools.create("a.txt", REWRITE);
    expect(await ws.bytes("a.txt")).toEqual(Buffer.from(REWRITE, "latin1"));
    expect(result.bytes).toBe(REWRITE.length);
    expect(result.stored_differs).toEqual([kept("windows-1252")]);
  });

  it("writes UTF-8 and says so when the encoding cannot hold the text", async () => {
    const ws = await workspace({ "a.txt": LATIN });
    const result = await ws.tools.create("a.txt", "Gr\u00fc\u00dfe \u{1f600}\n");
    expect(await ws.bytes("a.txt")).toEqual(Buffer.from("Gr\u00fc\u00dfe \u{1f600}\n", "utf8"));
    expect(result.stored_differs).toEqual([
      'The file was windows-1252 and cannot hold "\u{1f600}", so it was written as UTF-8.'
    ]);
  });

  it.each([
    ["CRLF to LF", "run.sh", "echo a\r\necho b\r\n", "echo a\necho b\n"],
    ["LF to CRLF", "run.bat", "echo a\necho b\n", "echo a\r\necho b\r\n"],
    ["LF text over a changed CRLF file", "a.txt", "one\r\ntwo\r\n", "gr\u00fcn\nrot\n"]
  ])("writes line endings as sent, %s", async (_name, file, before, sent) => {
    const ws = await workspace({ [file]: before });
    const result = await ws.tools.create(file, sent);
    expect(await ws.bytes(file)).toEqual(Buffer.from(sent, "utf8"));
    expect(result.stored_differs).toBeUndefined();
  });

  it("keeps windows-1252 with the line endings sent for changed text", async () => {
    const ws = await workspace({ "a.txt": LATIN });
    await ws.tools.create("a.txt", "Ma\u00df\r\n");
    expect(await ws.bytes("a.txt")).toEqual(Buffer.from("Ma\u00df\r\n", "latin1"));
  });

  const LEGACY = "The file was read as windows-1252, now it is UTF-8.";
  const UNMARKED = "The file was UTF-8 with a byte-order mark, now the mark is removed.";
  const WIDE = "The file was utf-16le, now it is UTF-8 and the byte-order mark is removed.";
  const TABLE = "name;city\nJ\u00fcrgen;K\u00f6ln\n";

  it.each([
    ["windows-1252", Buffer.from(TABLE, "latin1"), LEGACY],
    ["byte-order mark", bom(TABLE), UNMARKED],
    ["UTF-16", utf16(TABLE), WIDE],
    ["windows-1252 and CRLF", Buffer.from(TABLE.replace(/\n/g, "\r\n"), "latin1"), LEGACY]
  ])(
    "re-encodes to plain UTF-8 when the same text is written and says so, %s",
    async (_name, before, note) => {
      const ws = await workspace({ "a.csv": before });
      const result = await ws.tools.create("a.csv", TABLE);
      expect(await ws.bytes("a.csv")).toEqual(Buffer.from(TABLE, "utf8"));
      expect(result.stored_differs).toEqual([note]);
    }
  );

  it.each([
    ["nothing changes", Buffer.from(TABLE, "utf8"), TABLE],
    ["only the line endings change", Buffer.from(TABLE.replace(/\n/g, "\r\n"), "utf8"), TABLE],
    ["the text brings the mark the file had", bom(TABLE), `\ufeff${TABLE}`]
  ])("adds no note to a same-text write where %s", async (_name, before, sent) => {
    const ws = await workspace({ "a.csv": before });
    const result = await ws.tools.create("a.csv", sent);
    expect(await ws.bytes("a.csv")).toEqual(Buffer.from(sent, "utf8"));
    expect(result.stored_differs).toBeUndefined();
  });

  it.each([
    [
      "UTF-8 with a byte-order mark",
      bom("port = 1\n"),
      bom(REWRITE),
      "UTF-8 with a byte-order mark"
    ],
    ["UTF-16", utf16("port = 1\n"), utf16(REWRITE), "utf-16le"]
  ])("keeps %s for changed text and says so", async (_name, before, after, named) => {
    const ws = await workspace({ "a.txt": before });
    const result = await ws.tools.create("a.txt", REWRITE);
    expect(await ws.bytes("a.txt")).toEqual(after);
    expect(result.stored_differs).toEqual([kept(named)]);
  });

  it("drops the mark of a JSON file rewritten with the same text", async () => {
    const ws = await workspace({ "a.json": bom('{ "port": 1 }\n') });
    await ws.tools.create("a.json", '{ "port": 1 }\n');
    expect(await ws.bytes("a.json")).toEqual(Buffer.from('{ "port": 1 }\n'));
  });

  it("does not double a mark the text brings itself", async () => {
    const ws = await workspace({ "a.txt": bom("port = 1\n") });
    const result = await ws.tools.create("a.txt", `\ufeff${REWRITE}`);
    expect(await ws.bytes("a.txt")).toEqual(bom(REWRITE));
    expect(result.stored_differs).toBeUndefined();
  });

  it.each([
    ["pure ASCII", Buffer.from("port = 1\n")],
    ["UTF-8", Buffer.from("Gr\u00fc\u00dfe\n", "utf8")],
    ["bytes that are also valid UTF-8", Buffer.from("CAF\u00c9\u00a0NOIR\n", "latin1")],
    ["binary", Buffer.from([0x89, 0x50, 0x00, 0xfc, 0x0d, 0x0a])]
  ])("writes UTF-8 over a %s file without a note", async (_name, before) => {
    const ws = await workspace({ "a.txt": before });
    const result = await ws.tools.create("a.txt", REWRITE);
    expect(await ws.bytes("a.txt")).toEqual(Buffer.from(REWRITE, "utf8"));
    expect(result.stored_differs).toBeUndefined();
  });

  it("keeps windows-1252 for a long ASCII file with a lone umlaut", async () => {
    const before = Buffer.from(`${"x".repeat(5000)}f\u00fcr${"y".repeat(5000)}`, "latin1");
    const ws = await workspace({ "a.txt": before });
    await ws.tools.replace("a.txt", "f\u00fcr", "f\u00fcrs");
    await ws.tools.create("a.txt", REWRITE);
    expect(await ws.bytes("a.txt")).toEqual(Buffer.from(REWRITE, "latin1"));
  });

  it("writes UTF-8 over an encoding it cannot write back and says so", async () => {
    const before = Buffer.from(
      "a4b5a4d1a4d1aef0abdca66ea141a7daadcca440b05fa568a4bdb6e9b4b2a842a1430a",
      "hex"
    );
    const ws = await workspace({ "a.txt": before });
    const result = await ws.tools.create("a.txt", REWRITE);
    expect(await ws.bytes("a.txt")).toEqual(Buffer.from(REWRITE, "utf8"));
    expect(result.stored_differs).toEqual([
      "The file was read as big5, which this editor cannot write back, so it was written as UTF-8."
    ]);
  });

  it("writes UTF-8 over a damaged UTF-8 file and keeps its mark", async () => {
    const damaged = Buffer.concat([bom("Gr\u00fc\u00dfe "), Buffer.from([0xfc, 0x0a])]);
    const ws = await workspace({ "a.txt": damaged });
    const result = await ws.tools.create("a.txt", REWRITE);
    expect(await ws.bytes("a.txt")).toEqual(bom(REWRITE));
    expect(result.stored_differs).toEqual([kept("UTF-8 with a byte-order mark")]);
  });

  it("a new file is UTF-8 with the line endings it was sent with", async () => {
    const ws = await workspace({});
    await ws.tools.create("new.txt", "gr\u00fcn\r\nrot\n");
    expect(await ws.bytes("new.txt")).toEqual(Buffer.from("gr\u00fcn\r\nrot\n", "utf8"));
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
