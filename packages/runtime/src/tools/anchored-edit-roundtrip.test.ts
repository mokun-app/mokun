import { afterEach, describe, expect, it } from "vitest";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { applyAnchoredEditsToFile } from "./anchored-edit.js";
import { AnchorStateManager } from "./anchor-state-manager.js";
import {
  decodeTextFile,
  detectLineEnding,
  encodeTextFile
} from "./workspace-write/text-file-codec.js";
import { makeTempDir } from "@mokun/core/test-support";

async function fixture(name: string, bytes: Buffer | string): Promise<string> {
  const dir = await makeTempDir("mokun-anchored-rt-");
  const file = path.join(dir, name);
  await writeFile(file, bytes);
  return file;
}

afterEach(() => AnchorStateManager.reset());

describe("anchored edit keeps the file's byte conventions", () => {
  it("keeps CRLF on every line, including inserted ones", async () => {
    const file = await fixture("crlf.txt", "alpha\r\nbeta\r\ngamma\r\n");
    const result = await applyAnchoredEditsToFile(file, "crlf.txt", [
      { edit_type: "replace", anchor: "beta", text: "beta2\nbeta3" }
    ]);
    expect(result.success).toBe(true);
    expect((await readFile(file)).toString("utf8")).toBe("alpha\r\nbeta2\r\nbeta3\r\ngamma\r\n");
  });

  it("keeps a UTF-8 BOM", async () => {
    const file = await fixture(
      "bom.txt",
      Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("one\ntwo\n")])
    );
    const result = await applyAnchoredEditsToFile(file, "bom.txt", [
      { edit_type: "replace", anchor: "two", text: "zwei" }
    ]);
    expect(result.success).toBe(true);
    const out = await readFile(file);
    expect([...out.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(out.subarray(3).toString("utf8")).toBe("one\nzwei\n");
  });

  it("writes a windows-1252 file back byte-for-byte outside the edit", async () => {
    const original = Buffer.concat([
      Buffer.from("Empf"),
      Buffer.from([0xe4]),
      Buffer.from("nger: M"),
      Buffer.from([0xfc]),
      Buffer.from("ller\nPreis: 5 "),
      Buffer.from([0x80]),
      Buffer.from("\nende\n")
    ]);
    const file = await fixture("latin.txt", original);
    const result = await applyAnchoredEditsToFile(file, "latin.txt", [
      { edit_type: "replace", anchor: "ende", text: "schluss" }
    ]);
    expect(result.success).toBe(true);
    const expected = Buffer.concat([
      original.subarray(0, original.length - 5),
      Buffer.from("schluss\n")
    ]);
    expect((await readFile(file)).equals(expected)).toBe(true);
  });

  it("refuses text a windows-1252 file cannot hold instead of writing replacement characters", async () => {
    const original = Buffer.concat([Buffer.from("M"), Buffer.from([0xfc]), Buffer.from("ll\nx\n")]);
    const file = await fixture("latin2.txt", original);
    const result = await applyAnchoredEditsToFile(file, "latin2.txt", [
      { edit_type: "replace", anchor: "x", text: "中" }
    ]);
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/windows-1252/);
    expect((await readFile(file)).equals(original)).toBe(true);
  });

  it("round-trips UTF-16LE with its BOM", async () => {
    const original = Buffer.concat([
      Buffer.from([0xff, 0xfe]),
      Buffer.from("eins\r\nzwei\r\n", "utf16le")
    ]);
    const file = await fixture("u16.txt", original);
    const result = await applyAnchoredEditsToFile(file, "u16.txt", [
      { edit_type: "replace", anchor: "zwei", text: "drei" }
    ]);
    expect(result.success).toBe(true);
    const out = await readFile(file);
    expect([...out.subarray(0, 2)]).toEqual([0xff, 0xfe]);
    expect(out.subarray(2).toString("utf16le")).toBe("eins\r\ndrei\r\n");
  });
});

describe("text-file codec", () => {
  it("picks the dominant line ending and defaults to LF", () => {
    expect(detectLineEnding("a\r\nb\r\nc\n")).toBe("\r\n");
    expect(detectLineEnding("a\nb\r\nc\n")).toBe("\n");
    expect(detectLineEnding("no breaks")).toBe("\n");
  });

  it("round-trips decoded bytes unchanged", () => {
    const bytes = Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0d, 0x0a]);
    const decoded = decodeTextFile(bytes);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    const encoded = encodeTextFile(decoded.text, decoded.codec);
    expect(encoded.ok && encoded.bytes.equals(bytes)).toBe(true);
  });
});

describe("anchored edits that collide are reported, not silently merged", () => {
  const body = "l1\nl2\nl3\nl4\nl5\n";

  it("rejects an edit whose range overlaps an earlier edit's range", async () => {
    const file = await fixture("overlap.txt", body);
    const result = await applyAnchoredEditsToFile(file, "overlap.txt", [
      { edit_type: "replace", anchor: "l2", end_anchor: "l4", text: "X" },
      { edit_type: "replace", anchor: "l3", end_anchor: "l5", text: "Y" }
    ]);
    expect(result.applied).toBe(1);
    expect(result.success).toBe(false);
    expect(result.failed).toHaveLength(1);
    expect(result.failed![0]!.error).toMatch(/Conflicts with another edit/);
    expect(await readFile(file, "utf8")).toBe("l1\nX\nl5\n");
  });

  it("rejects an insertion inside a replaced range", async () => {
    const file = await fixture("inside.txt", body);
    const result = await applyAnchoredEditsToFile(file, "inside.txt", [
      { edit_type: "replace", anchor: "l2", end_anchor: "l4", text: "X" },
      { edit_type: "insert_after", anchor: "l3", text: "lost" }
    ]);
    expect(result.failed).toHaveLength(1);
    expect(await readFile(file, "utf8")).toBe("l1\nX\nl5\n");
  });

  it("places a same-line replace and insert_after deterministically in either request order", async () => {
    const replaceFirst = await fixture("a.txt", body);
    await applyAnchoredEditsToFile(replaceFirst, "a.txt", [
      { edit_type: "replace", anchor: "l2", text: "A\nB\nC" },
      { edit_type: "insert_after", anchor: "l2", text: "after" }
    ]);
    const insertFirst = await fixture("b.txt", body);
    await applyAnchoredEditsToFile(insertFirst, "b.txt", [
      { edit_type: "insert_after", anchor: "l2", text: "after" },
      { edit_type: "replace", anchor: "l2", text: "A\nB\nC" }
    ]);
    const expected = "l1\nA\nB\nC\nafter\nl3\nl4\nl5\n";
    expect(await readFile(replaceFirst, "utf8")).toBe(expected);
    expect(await readFile(insertFirst, "utf8")).toBe(expected);
  });

  it("keeps two insertions at one gap in request order", async () => {
    const file = await fixture("gap.txt", body);
    await applyAnchoredEditsToFile(file, "gap.txt", [
      { edit_type: "insert_after", anchor: "l2", text: "first" },
      { edit_type: "insert_before", anchor: "l3", text: "second" }
    ]);
    expect(await readFile(file, "utf8")).toBe("l1\nl2\nfirst\nsecond\nl3\nl4\nl5\n");
  });
});

describe("anchored edit without new content", () => {
  const body = "a = 1\nb = 2\nc = 3\n";

  it.each(["replace", "insert_after", "insert_before", "replace_block", "insert_after_block"])(
    "%s is refused and the file stays",
    async (editType) => {
      const file = await fixture("v.py", body);
      const result = await applyAnchoredEditsToFile(file, "v.py", [
        { edit_type: editType as "replace", anchor: "b = 2", end_anchor: "b = 2" }
      ]);
      expect(result.success).toBe(false);
      expect(result.error).toContain('"text"');
      expect(await readFile(file, "utf8")).toBe(body);
    }
  );

  it("still deletes the line for an explicit empty text", async () => {
    const file = await fixture("v.py", body);
    const result = await applyAnchoredEditsToFile(file, "v.py", [{ anchor: "b = 2", text: "" }]);
    expect(result.success).toBe(true);
    expect(await readFile(file, "utf8")).toBe("a = 1\nc = 3\n");
  });
});
